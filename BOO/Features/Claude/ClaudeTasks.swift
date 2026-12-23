import Foundation
import JavaScriptCore

/// A tool call Claude Code asks permission for. `always` names what "Always allow" would allow; nil when it isn't offered.
struct ClaudeRequest: Identifiable, Equatable { let id: String, tool: String, verb: String, detail: String; let always: String? }

struct ClaudeTask: Identifiable, Equatable {
    enum State { case running, waiting, done, failed }
    /// The session.
    let id: String
    var title: String, folder: String
    var state = State.running
    var since: Date
    /// What Claude said last, or what it waits for.
    var note = ""
    var requests: [ClaudeRequest] = []
}

/// Shown in the notch: a request until it is answered, the rest for a few seconds.
struct ClaudeAlert: Equatable {
    enum Kind: String { case permission, question, done, failed }
    let kind: Kind, taskID: String, title: String, folder: String, note: String
    var request: ClaudeRequest?
}

enum ClaudeAnswer { case allow, always, deny }

/// How BOO reads Claude Code's hooks (port of windows/src/core/claude.ts; keep the two in step, both run windows/test/claude-vector.json).
/// Format: https://code.claude.com/docs/en/hooks
enum ClaudeHooks {
    /// Text from a session is shown next to Allow: nothing in it may hide or reorder the rest.
    static func plain(_ s: String) -> String {
        String(String.UnicodeScalarView(s.unicodeScalars.filter {
            switch $0.value {
            case 0...8, 0x0B...0x1F, 0x7F, 0x200B...0x200F, 0x202A...0x202E, 0x2060...0x2069, 0xFEFF: return false
            default: return true
            }
        }))
    }

    private static func trimmed(_ s: String) -> String { plain(s).trimmingCharacters(in: .whitespacesAndNewlines) }
    static func note(_ s: Any?) -> String { String(trimmed(s as? String ?? "").prefix(300)) }

    /// The first line of what was asked, without the context an editor adds. Empty when no person typed it.
    static func title(_ prompt: String) -> String {
        let own = prompt
            .replacingOccurrences(of: #"<(ide_[a-z_]+|system-reminder|task-notification)[^>]*>[\s\S]*?(</\1>|$)"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: "</?pasted_content[^>]*>", with: "", options: .regularExpression)
        return String((trimmed(own).components(separatedBy: "\n").first ?? "").prefix(200))
    }

    private static let verbs: [String: (String, String)] = [
        "Bash": ("Run", "command"), "PowerShell": ("Run", "command"), "Monitor": ("Run", "command"), "Edit": ("Edit", "file_path"), "Write": ("Write", "file_path"),
        "Read": ("Read", "file_path"), "NotebookEdit": ("Edit", "notebook_path"), "WebFetch": ("Open", "url"), "WebSearch": ("Search", "query"),
    ]
    private static let detailMax = 4000

    /// What the tool would do, in one word and the text that matters.
    static func describe(_ tool: String, _ input: Any?) -> (verb: String, detail: String) {
        let i = input as? [String: Any] ?? [:]
        var detail = verbs[tool].flatMap { i[$0.1] as? String } ?? ""
        let verb = detail.isEmpty ? (tool.hasPrefix("mcp__") ? String(tool.dropFirst(5)) : tool).replacingOccurrences(of: "__", with: " › ") : verbs[tool]!.0
        if detail.isEmpty, !i.isEmpty, let d = try? JSONSerialization.data(withJSONObject: i, options: [.sortedKeys, .withoutEscapingSlashes]) { detail = String(decoding: d, as: UTF8.self) }
        detail = trimmed(detail)
        if detail.count > detailMax { detail = "\(detail.prefix(detailMax))\n… \(detail.count - detailMax) more characters. Read them in Claude before you allow this." }
        return (plain(verb), detail)
    }

    /// The part of Claude's own suggestions behind "Always allow": rules and folders, never a change of permission mode.
    static func always(_ suggestions: Any?) -> (label: String, updates: [[String: Any]])? {
        var names: [String] = []
        let updates = (suggestions as? [[String: Any]] ?? []).filter { s in
            if s["type"] as? String == "addRules", s["behavior"] as? String == "allow", let rules = s["rules"] as? [[String: Any]] {
                names += rules.map { r in
                    let tool = r["toolName"] as? String ?? ""
                    return (r["ruleContent"] as? String).map { "\(tool)(\($0))" } ?? tool
                }
                return true
            }
            if s["type"] as? String == "addDirectories", let dirs = s["directories"] as? [String] { names += dirs.map { "files in \($0)" }; return true }
            return false
        }
        return names.isEmpty ? nil : (plain(names.joined(separator: ", ")), updates)
    }

    /// The hook's reply for an answer given in BOO.
    static func decision(_ answer: ClaudeAnswer, _ suggestions: Any?) -> Data {
        var d: [String: Any] = ["behavior": answer == .deny ? "deny" : "allow"]
        if answer == .deny { d["message"] = "The user denied this from BOO." }
        if answer == .always { d["updatedPermissions"] = always(suggestions)?.updates ?? [] }
        return (try? JSONSerialization.data(withJSONObject: ["hookSpecificOutput": ["hookEventName": "PermissionRequest", "decision": d]])) ?? Data()
    }

    /// True when the end of a transcript shows the turn was interrupted after `since`. Esc runs no hook that every version of
    /// Claude Code knows, and one it doesn't know makes older versions open with a warning.
    static func wasInterrupted(tail: String, since: Date) -> Bool {
        for line in tail.split(separator: "\n").reversed() {
            guard let e = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any], // the first line of a tail is cut
                  let type = e["type"] as? String, type == "user" || type == "assistant" else { continue }
            guard type == "user", let at = (e["timestamp"] as? String).flatMap({ try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }), at > since else { return false }
            return line.contains("[Request interrupted by user")
        }
        return false
    }

    /// Runs started by a script or an SDK (`claude -p`) have nobody waiting for them: they never show, and are never held up.
    static func isScripted(_ entry: String) -> Bool { entry.hasPrefix("sdk-") }

    // MARK: Claude Code's settings.json

    /// Every hook BOO adds names this file, which is how it finds its own again.
    static let file = "claude-hook.curl"
    /// Claude Code waits this long for an answer from BOO; its own prompt is on screen all along.
    static let answerSeconds = 3600

    /// Always exits 0, so Claude carries on as usual while BOO is closed.
    static func command(_ curlFile: String) -> String {
        let home = NSHomeDirectory()
        let path = curlFile.hasPrefix(home + "/") ? "$HOME" + curlFile.dropFirst(home.count) : curlFile
        return "/usr/bin/curl -q -K \"\(path)\" -H \"X-Boo-Entry: $CLAUDE_CODE_ENTRYPOINT\" || true"
    }

    /// Where the hook sends what Claude Code tells it, and the token that proves it comes from this user's own hook.
    static func curlConfig(port: UInt16, token: String) -> String {
        ["url = \"http://127.0.0.1:\(port)/claude\"", "header = \"X-Boo-Token: \(token)\"", "header = \"Content-Type: application/json\"", "header = \"Expect:\"",
         "data-binary = \"@-\"", "noproxy = \"*\"", "silent", "fail", ""].joined(separator: "\n")
    }

    /// settings.json with BOO's hooks (`command`) or without them (nil). Everything else keeps its place, which Foundation's
    /// JSON can't promise, so this runs the same few lines of JavaScript as BOO for Windows. nil when the file isn't a JSON object.
    static func settings(_ text: String, command: String?) -> String? {
        guard let js = JSContext(), let f = js.evaluateScript(mergeScript) else { return nil }
        let out = f.call(withArguments: [text, command as Any? ?? NSNull(), file, answerSeconds])
        return js.exception == nil ? out?.toString() : nil
    }

    private static let mergeScript = #"""
    (function (text, command, FILE, ANSWER_SECONDS) {
      const isOurs = (h) => String((h && h.command) || '').includes(FILE);
      const root = text.trim() ? JSON.parse(text.replace(/^\ufeff/, '')) : {};
      if (!root || typeof root !== 'object' || Array.isArray(root)) throw new Error('not an object');
      const hooks = root.hooks ?? {};
      if (typeof hooks !== 'object' || Array.isArray(hooks)) throw new Error('hooks is not an object');
      for (const event of Object.keys(hooks)) {
        if (!Array.isArray(hooks[event])) continue;
        const mine = (g) => Array.isArray(g && g.hooks) && g.hooks.some(isOurs);
        if (!hooks[event].some(mine)) continue;
        hooks[event] = hooks[event].map((g) => (mine(g) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g)).filter((g) => !Array.isArray(g && g.hooks) || g.hooks.length);
        if (!hooks[event].length) delete hooks[event];
      }
      if (command) {
        for (const event of ['UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'StopFailure', 'SessionEnd']) {
          const h = { type: 'command', command, timeout: event === 'PermissionRequest' ? ANSWER_SECONDS : 5 };
          if (event.startsWith('PostToolUse')) h.async = true; // runs on every tool call, so Claude never waits for it
          hooks[event] = [...(hooks[event] ?? []), { hooks: [h] }];
        }
      }
      if (Object.keys(hooks).length) root.hooks = hooks; else delete root.hooks;
      return JSON.stringify(root, null, 2) + '\n';
    })
    """#
}

/// Everything known about running sessions. `hook` returns what to tell the user, if anything, and whether it waits for an answer.
struct ClaudeBoard {
    struct Pending { let request: ClaudeRequest, taskID: String; let input: NSDictionary?; let suggestions: Any? }

    /// A finished task stays listed this long.
    static let doneFor: TimeInterval = 30 * 60
    /// These need an answer typed or picked in Claude itself, so BOO only points to them.
    private static let asks = ["AskUserQuestion": "Claude has a question for you", "ExitPlanMode": "A plan is ready for you to read"]

    private(set) var tasks: [ClaudeTask] = []
    private(set) var pending: [Pending] = []
    private(set) var transcripts: [String: String] = [:]

    private func index(_ id: String) -> Int? { tasks.firstIndex { $0.id == id } }

    private mutating func upsert(_ id: String, _ m: [String: Any], _ now: Date) -> Int {
        if let t = m["transcript_path"] as? String, !t.isEmpty { transcripts[id] = t }
        if let i = index(id) { return i }
        let folder = ClaudeHooks.plain((m["cwd"] as? String ?? "").split(separator: "/").last.map(String.init) ?? "")
        tasks.append(ClaudeTask(id: id, title: folder.isEmpty ? "Claude Code" : folder, folder: folder, since: now))
        return tasks.count - 1
    }

    mutating func hook(_ m: [String: Any], requestID: String, now: Date) -> (alert: ClaudeAlert?, hold: Bool) {
        guard let id = m["session_id"] as? String, !id.isEmpty else { return (nil, false) }
        func alert(_ kind: ClaudeAlert.Kind, _ t: ClaudeTask) -> ClaudeAlert { ClaudeAlert(kind: kind, taskID: t.id, title: t.title, folder: t.folder, note: t.note) }
        let tool = m["tool_name"] as? String ?? ""
        switch m["hook_event_name"] as? String {
        case "UserPromptSubmit":
            let known = index(id) != nil, i = upsert(id, m, now)
            let title = ClaudeHooks.title(m["prompt"] as? String ?? "")
            if !title.isEmpty { tasks[i].title = title }
            // A background agent reporting back continues the same task: only a new prompt restarts its clock.
            if !title.isEmpty || !known || tasks[i].state != .running { tasks[i].since = now }
            set(i, .running, "")
        case "PermissionRequest":
            let i = upsert(id, m, now)
            if let ask = Self.asks[tool] { set(i, .waiting, ask); return (alert(.question, tasks[i]), false) }
            tasks[i].note = ""
            let (verb, detail) = ClaudeHooks.describe(tool, m["tool_input"])
            let r = ClaudeRequest(id: requestID, tool: tool, verb: verb, detail: detail, always: ClaudeHooks.always(m["permission_suggestions"])?.label)
            pending.append(Pending(request: r, taskID: id, input: m["tool_input"] as? NSDictionary, suggestions: m["permission_suggestions"]))
            refresh(i)
            return (nil, true)
        case "PostToolUse", "PostToolUseFailure":
            // It ran, so it was answered in Claude itself.
            guard let i = index(id) else { break }
            if let p = pending.first(where: { $0.taskID == id && $0.request.tool == tool && $0.input == m["tool_input"] as? NSDictionary }) { drop(p.request.id) }
            else if tasks[i].state == .waiting, tasks[i].requests.isEmpty { set(i, .running, "") } // the question or plan was dealt with
        case "Stop":
            let i = upsert(id, m, now)
            pending.removeAll { $0.taskID == id }
            // Its agents are still working and will wake it up: not done yet. (A background shell may run forever, so it doesn't count.)
            let busy = (m["background_tasks"] as? [[String: Any]] ?? []).contains { ["subagent", "workflow", "teammate"].contains($0["type"] as? String ?? "") }
            if busy { set(i, .running, ""); break }
            tasks[i].since = now
            set(i, .done, ClaudeHooks.note(m["last_assistant_message"]))
            return (alert(.done, tasks[i]), false)
        case "StopFailure":
            let i = upsert(id, m, now)
            pending.removeAll { $0.taskID == id }
            tasks[i].since = now
            set(i, .failed, ClaudeHooks.note(m["last_assistant_message"]))
            return (alert(.failed, tasks[i]), false)
        case "SessionEnd": remove(id)
        default: break
        }
        return (nil, false)
    }

    private mutating func set(_ i: Int, _ state: ClaudeTask.State, _ note: String) {
        tasks[i].state = state
        tasks[i].note = note
        refresh(i)
    }

    /// Keeps a task's requests and state in line with what is pending.
    private mutating func refresh(_ i: Int) {
        tasks[i].requests = pending.filter { $0.taskID == tasks[i].id }.map(\.request)
        if !tasks[i].requests.isEmpty { tasks[i].state = .waiting }
        else if tasks[i].state == .waiting, tasks[i].note.isEmpty { tasks[i].state = .running }
    }

    /// Forgets a request: answered here, answered in Claude, or its session hung up.
    mutating func drop(_ requestID: String) {
        guard let p = pending.first(where: { $0.request.id == requestID }) else { return }
        pending.removeAll { $0.request.id == requestID }
        if let i = index(p.taskID) { refresh(i) }
    }

    mutating func remove(_ id: String) {
        pending.removeAll { $0.taskID == id }
        transcripts[id] = nil
        tasks.removeAll { $0.id == id }
    }

    /// Newest first, with the ones that need the user on top. Old finished ones go.
    mutating func view(_ now: Date) -> [ClaudeTask] {
        for t in tasks where (t.state == .done || t.state == .failed) && now.timeIntervalSince(t.since) > Self.doneFor { remove(t.id) }
        func rank(_ t: ClaudeTask) -> Int { t.state == .waiting ? 0 : t.state == .running ? 1 : 2 }
        return tasks.sorted { rank($0) == rank($1) ? $0.since > $1.since : rank($0) < rank($1) }
    }
}
