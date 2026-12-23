import SwiftUI
import XCTest
@testable import BOO

@MainActor
final class ClaudeTests: XCTestCase {
    /// The same file the Windows tests use: both apps must read Claude Code's hooks the same way.
    private func vector() throws -> [String: Any] {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("windows/test/claude-vector.json"))) as? [String: Any])
    }

    func testSessionsMatchWindows() throws {
        for c in try XCTUnwrap(try vector()["sessions"] as? [[String: Any]]) {
            let name = c["name"] as? String ?? ""
            var b = ClaudeBoard()
            for (i, s) in (c["steps"] as? [[String: Any]] ?? []).enumerated() {
                let at = Date(timeIntervalSince1970: Double(i)), step = "\(name), step \(i)"
                if let id = s["answer"] as? String { b.drop(id) } else {
                    var m: [String: Any] = ["session_id": "s", "cwd": "/code/shop"]
                    m.merge(try XCTUnwrap(s["hook"] as? [String: Any])) { $1 }
                    let r = b.hook(m, requestID: "r\(i)", now: at)
                    XCTAssertEqual(r.alert?.kind.rawValue, s["alert"] as? String, step)
                    XCTAssertEqual(r.hold, s["hold"] as? Bool ?? false, step)
                }
                let t = b.view(at).first, row = s["row"] as? [String: Any]
                XCTAssertEqual(t.map { "\($0.state)" }, row?["state"] as? String, step)
                XCTAssertEqual(t?.title, row?["title"] as? String, step)
                XCTAssertEqual(t?.note, row?["note"] as? String, step)
                XCTAssertEqual(t?.requests.map(\.detail), row?["requests"] as? [String], step)
                XCTAssertEqual(t.map { Int($0.since.timeIntervalSince1970 * 1000) }, row?["since"] as? Int, step)
            }
        }
    }

    func testTextRulesMatchWindows() throws {
        let v = try vector()
        for t in try XCTUnwrap(v["titles"] as? [[String: String]]) { XCTAssertEqual(ClaudeHooks.title(t["prompt"]!), t["title"]) }
        for d in try XCTUnwrap(v["details"] as? [[String: Any]]) {
            let r = ClaudeHooks.describe(d["tool"] as! String, d["input"])
            XCTAssertEqual(r.verb, d["verb"] as? String)
            XCTAssertEqual(r.detail, d["detail"] as? String)
        }
        for a in try XCTUnwrap(v["always"] as? [[String: Any]]) { XCTAssertEqual(ClaudeHooks.always(a["suggestions"])?.label, a["label"] as? String) }
        for i in try XCTUnwrap(v["interrupted"] as? [[String: Any]]) {
            XCTAssertEqual(ClaudeHooks.wasInterrupted(tail: i["tail"] as! String, since: Date(timeIntervalSince1970: (i["since"] as! Double) / 1000)), i["interrupted"] as? Bool)
        }
        XCTAssertTrue(ClaudeHooks.describe("Bash", ["command": String(repeating: "x", count: 4000) + " && rm -rf ~"]).detail.contains("12 more characters"))
    }

    func testSettingsFile() throws {
        for c in try XCTUnwrap(try vector()["settings"] as? [[String: Any]]) {
            let text = c["text"] as! String
            let on = try XCTUnwrap(ClaudeHooks.settings(text, command: "run \(ClaudeHooks.file)"))
            XCTAssertEqual(ClaudeHooks.settings(on, command: "run \(ClaudeHooks.file)"), on, "twice changes nothing")
            let keys = c["keys"] as! [String], places = keys.compactMap { on.range(of: "\n  \"\($0)\":")?.lowerBound }
            XCTAssertEqual(places.count, keys.count)
            XCTAssertEqual(places, places.sorted(), "keeps the order")
            func object(_ s: String) throws -> NSDictionary { try XCTUnwrap(JSONSerialization.jsonObject(with: Data(s.utf8)) as? NSDictionary) }
            XCTAssertEqual(try object(try XCTUnwrap(ClaudeHooks.settings(on, command: nil))), try object(text.isEmpty ? "{}" : text))
        }
        for bad in ["{ \"a\": 1, }", "[]", "\"x\"", "{\"hooks\":[]}"] { XCTAssertNil(ClaudeHooks.settings(bad, command: "x"), bad) }
    }

    // MARK: The service, with the real hook

    private struct Rig { let service: ClaudeService, data: URL, config: URL; var settings: URL { config.appendingPathComponent("settings.json") } }

    /// Throwaway folders: never the user's own Claude Code settings.
    private func rig() throws -> Rig {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("boo claude \(UUID().uuidString)")
        let data = base.appendingPathComponent("data"), config = base.appendingPathComponent("claude")
        try FileManager.default.createDirectory(at: config, withIntermediateDirectories: true)
        let s = ClaudeService(dataDir: data, configDir: config)
        addTeardownBlock { @MainActor in s.stop(); try? FileManager.default.removeItem(at: base) }
        return Rig(service: s, data: data, config: config)
    }

    private func until(_ what: String, _ ok: () -> Bool) async throws {
        for _ in 0..<200 where !ok() { try await Task.sleep(for: .milliseconds(25)) }
        XCTAssertTrue(ok(), what)
    }

    /// Runs the hook line from settings.json the way Claude Code does.
    private func run(_ r: Rig, _ message: [String: Any], entry: String = "cli", command: String? = nil) throws -> Task<String, Error> {
        var m: [String: Any] = ["session_id": "s1", "cwd": "/code/shop"]
        m.merge(message) { $1 }
        let p = Process(), input = Pipe(), output = Pipe()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", try command ?? line(r)]
        p.environment = ProcessInfo.processInfo.environment.merging(["CLAUDE_CODE_ENTRYPOINT": entry]) { $1 }
        p.standardInput = input
        p.standardOutput = output
        try p.run()
        try input.fileHandleForWriting.write(contentsOf: JSONSerialization.data(withJSONObject: m))
        try input.fileHandleForWriting.close()
        return Task.detached {
            let out = try output.fileHandleForReading.readToEnd() ?? Data()
            p.waitUntilExit()
            return "\(p.terminationStatus)" + String(decoding: out, as: UTF8.self)
        }
    }

    private func line(_ r: Rig) throws -> String {
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: r.settings)) as? [String: Any]
        let groups = (root?["hooks"] as? [String: Any])?["PermissionRequest"] as? [[String: Any]]
        return try XCTUnwrap((groups?.first?["hooks"] as? [[String: Any]])?.first?["command"] as? String)
    }

    private let rule: [String: Any] = ["type": "addRules", "behavior": "allow", "rules": [["toolName": "Bash", "ruleContent": "npm test"]], "destination": "localSettings"]
    private var ask: [String: Any] {
        ["hook_event_name": "PermissionRequest", "tool_name": "Bash", "tool_input": ["command": "npm test"], "permission_suggestions": [rule, ["type": "setMode", "mode": "acceptEdits"]]]
    }

    func testAnswersAndAlerts() async throws {
        let r = try rig(), s = r.service
        var alerts: [String] = []
        s.onAlert = { alerts.append($0.kind.rawValue) }
        try Data(#"{"model":"opus"}"#.utf8).write(to: r.settings)
        s.connect()
        try await until("connected") { s.isConnected }
        XCTAssertEqual(try String(contentsOf: r.settings.appendingPathExtension("boo-backup"), encoding: .utf8), #"{"model":"opus"}"#)
        let command = try line(r)

        let started = try await run(r, ["hook_event_name": "UserPromptSubmit", "prompt": "Fix the cart – ünïcode"]).value
        XCTAssertEqual(started, "0")
        XCTAssertEqual(s.tasks.first?.title, "Fix the cart – ünïcode")

        for (answer, reply) in [(ClaudeAnswer.allow, ["behavior": "allow"]), (.deny, ["behavior": "deny", "message": "The user denied this from BOO."]), (.always, ["behavior": "allow", "updatedPermissions": [rule]])] as [(ClaudeAnswer, [String: Any])] {
            let asked = try run(r, ask)
            try await until("asked") { s.alert?.request != nil }
            let request = try XCTUnwrap(s.alert?.request)
            XCTAssertEqual(request, ClaudeRequest(id: request.id, tool: "Bash", verb: "Run", detail: "npm test", always: "Bash(npm test)"))
            s.answer(request.id, answer)
            let out = try await asked.value
            XCTAssertEqual(out.first, "0")
            XCTAssertEqual(try JSONSerialization.jsonObject(with: Data(out.dropFirst().utf8)) as? NSDictionary,
                           ["hookSpecificOutput": ["hookEventName": "PermissionRequest", "decision": reply]] as NSDictionary)
            XCTAssertEqual(s.tasks.first?.state, .running)
        }

        // Dismissed from the notch it stays in the tab; answered in the terminal, the hook is let go without an answer.
        let asked = try run(r, ask)
        try await until("asked again") { s.alert != nil }
        s.dismiss()
        XCTAssertNil(s.alert)
        XCTAssertEqual(s.tasks.first?.requests.count, 1)
        _ = try await run(r, ["hook_event_name": "PostToolUse", "tool_name": "Bash", "tool_input": ["command": "npm test"]]).value
        let answeredThere = try await asked.value
        XCTAssertEqual(answeredThere, "0")

        _ = try await run(r, ["hook_event_name": "Stop", "last_assistant_message": "Fixed."]).value
        XCTAssertEqual(s.alert?.kind, .done)
        XCTAssertEqual(s.tasks.first?.note, "Fixed.")
        XCTAssertEqual(alerts, ["permission", "permission", "permission", "permission", "done"])

        _ = try await run(r, ["session_id": "s2", "hook_event_name": "UserPromptSubmit", "prompt": "x"], entry: "sdk-cli").value
        XCTAssertEqual(s.tasks.count, 1, "scripted runs never show")

        s.disconnect()
        XCTAssertEqual(try JSONSerialization.jsonObject(with: Data(contentsOf: r.settings)) as? NSDictionary, ["model": "opus"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: r.data.appendingPathComponent(ClaudeHooks.file).path))
        let after = try await run(r, ask, command: command).value
        XCTAssertEqual(after, "0", "a session that still has the hook carries on")
    }

    func testHangUpQuitAndToken() async throws {
        let r = try rig(), s = r.service
        s.connect()
        try await until("connected") { s.isConnected }
        let config = try String(contentsOf: r.data.appendingPathComponent(ClaudeHooks.file), encoding: .utf8)
        let url = try XCTUnwrap(config.firstMatch(of: /url = "([^"]+)"/)).1, token = try XCTUnwrap(config.firstMatch(of: /Token: (\w+)/)).1

        func post(_ token: String) throws -> Process {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/curl")
            p.arguments = ["-s", "-o", "/dev/null", "-f", "-H", "X-Boo-Token: \(token)", "-d", #"{"session_id":"s","hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}"#, String(url)]
            try p.run()
            return p
        }
        let stranger = try post("x")
        try await until("refused") { !stranger.isRunning }
        XCTAssertNotEqual(stranger.terminationStatus, 0)
        XCTAssertTrue(s.tasks.isEmpty)

        let terminal = try post(String(token))
        try await until("asked") { s.tasks.first?.requests.count == 1 }
        terminal.terminate()
        try await until("a closed terminal takes its request along") { s.tasks.first?.requests.isEmpty == true }

        let asked = try run(r, ask)
        try await until("asked") { s.alert != nil }
        s.stop()
        let out = try await asked.value
        XCTAssertEqual(out, "0", "quitting leaves the answer to Claude's own prompt")

        let next = ClaudeService(dataDir: r.data, configDir: r.config) // the hooks are still there: connects by itself
        next.start()
        try await until("connected again") { next.isConnected }
        next.stop()
    }

    func testLeavesABrokenSettingsFileAlone() async throws {
        let r = try rig()
        r.service.start()
        XCTAssertFalse(FileManager.default.fileExists(atPath: r.settings.path), "looking changes nothing")
        try Data("{ broken".utf8).write(to: r.settings)
        r.service.connect()
        try await until("refused") { r.service.error != nil }
        XCTAssertFalse(r.service.isConnected)
        XCTAssertEqual(try String(contentsOf: r.settings, encoding: .utf8), "{ broken")
    }

    /// With BOO_TEST_PNG_DIR set, writes pictures of the tab and the alert for a visual check.
    func testSnapshots() async throws {
        guard let dir = ProcessInfo.processInfo.environment["BOO_TEST_PNG_DIR"] else { throw XCTSkip("no output folder") }
        let r = try rig(), s = r.service
        let persistence = PersistenceController(inMemory: true), companion = CompanionStore(modelContext: persistence.mainContext)
        defer { _ = persistence } // keeps the store alive
        func snap(_ name: String, _ size: CGSize, _ view: some View) async throws {
            let host = NSHostingView(rootView: view.environmentObject(s).environmentObject(companion).frame(width: size.width, height: size.height, alignment: .top).background(Color(red: 0.36, green: 0.42, blue: 0.52)).environment(\.colorScheme, .dark))
            let window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled], backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            try await Task.sleep(for: .milliseconds(400))
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/\(name).png"))
        }
        func tab(_ name: String) async throws { try await snap(name, CGSize(width: 880, height: 250), ClaudeTabView().background(Color.black)) }
        func alert(_ name: String) async throws { try await snap(name, CGSize(width: 380, height: 230), ClaudeAlertView(alert: try XCTUnwrap(s.alert), notchHeight: 32, onOpen: {})) }
        try await tab("claude_off")
        s.connect()
        try await until("connected") { s.isConnected }
        try await tab("claude_empty")
        _ = try await run(r, ["session_id": "s3", "hook_event_name": "UserPromptSubmit", "prompt": "Why is the build slow?", "cwd": "/code/api"]).value
        _ = try await run(r, ["session_id": "s3", "hook_event_name": "Stop", "last_assistant_message": "The type checker runs twice. I removed the second run, so a build now takes 40 seconds instead of 95."]).value
        try await alert("alert_done")
        s.dismiss()
        _ = try await run(r, ["session_id": "s2", "hook_event_name": "UserPromptSubmit", "prompt": "Write the release notes for the Windows version and send them to the team before Friday evening, then update the changelog and the website", "cwd": "/code/docs"]).value
        _ = try await run(r, ["hook_event_name": "UserPromptSubmit", "prompt": "Fix the cart total when a coupon is removed"]).value
        _ = try run(r, ask)
        try await until("asked") { s.alert != nil }
        try await alert("alert_permission")
        _ = try run(r, ["hook_event_name": "PermissionRequest", "tool_name": "Bash", "tool_input": ["command": "git add -A && git commit -m \"Fix the cart total when a coupon is removed\" && npm run build --workspace=web && npm test -- --run --reporter=dot && git push origin main && gh release create v2.0.1 --notes-file CHANGELOG.md --title 'Cart fixes'"]])
        try await until("asked twice") { s.tasks.first?.requests.count == 2 }
        try await tab("claude_tab")
        s.dismiss()
        try await alert("alert_long")
    }
}
