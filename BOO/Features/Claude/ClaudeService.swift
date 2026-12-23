import Foundation
import Network

/// Running Claude Code sessions. A hook in Claude Code's own settings, added only when the user connects, posts what happens to a
/// server on 127.0.0.1. A permission request stays open until it is answered here or in Claude.
@MainActor
final class ClaudeService: ObservableObject {
    @Published private(set) var isConnected = false
    @Published private(set) var error: String?
    @Published private(set) var tasks: [ClaudeTask] = []
    /// What the notch shows: the oldest unanswered request, or for a few seconds that a task finished.
    @Published private(set) var alert: ClaudeAlert?
    /// Something new to tell the user (for the sound).
    var onAlert: (ClaudeAlert) -> Void = { _ in }

    static let flashSeconds: TimeInterval = 7

    private var board = ClaudeBoard()
    private var waiting: [String: ClaudeHookConnection] = [:]
    private var listener: NWListener?
    private var token = ""
    private var flash: ClaudeAlert?
    private var dismissed = Set<String>()
    private var ticker: Task<Void, Never>?
    private let curlFile: URL
    private let configDir: URL

    init(dataDir: URL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/BOO"),
         configDir: URL = ProcessInfo.processInfo.environment["CLAUDE_CONFIG_DIR"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude")) {
        curlFile = dataDir.appendingPathComponent(ClaudeHooks.file)
        self.configDir = configDir
    }

    private var settings: URL { configDir.appendingPathComponent("settings.json") }

    // MARK: Connecting

    /// BOO's hooks in settings.json are what "connected" means, so removing them by hand disconnects too.
    func start() {
        if (try? String(contentsOf: settings, encoding: .utf8))?.contains(ClaudeHooks.file) == true { connect() }
    }

    func connect() {
        error = nil
        guard FileManager.default.fileExists(atPath: configDir.path) else { error = "Claude Code isn’t set up on this Mac yet."; return }
        guard listener == nil else { return }
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        guard let l = try? NWListener(using: params) else { error = "BOO couldn’t open a local port."; return }
        listener = l
        token = (0..<24).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined() // the system generator is cryptographically secure
        l.newConnectionHandler = { [weak self] c in MainActor.assumeIsolated { self?.accept(c) } }
        l.stateUpdateHandler = { [weak self, weak l] s in
            MainActor.assumeIsolated {
                guard let self, let l, l === self.listener else { return }
                switch s {
                case .ready: self.ready(port: l.port?.rawValue ?? 0)
                case .failed: self.stop(); self.error = "BOO couldn’t open a local port."
                default: break
                }
            }
        }
        l.start(queue: .main)
    }

    private func ready(port: UInt16) {
        do {
            let fm = FileManager.default
            try fm.createDirectory(at: curlFile.deletingLastPathComponent(), withIntermediateDirectories: true)
            guard fm.createFile(atPath: curlFile.path, contents: Data(ClaudeHooks.curlConfig(port: port, token: token).utf8), attributes: [.posixPermissions: 0o600]) else { throw CocoaError(.fileWriteUnknown) }
            try write(command: ClaudeHooks.command(curlFile.path))
            isConnected = true
            ticker = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(10))
                    guard !Task.isCancelled else { return }
                    self?.prune()
                }
            }
        } catch {
            stop()
            self.error = error is Unreadable ? "Claude Code’s settings.json isn’t valid JSON, so BOO left it alone." : error.localizedDescription
        }
    }

    func disconnect() {
        error = nil
        if (try? String(contentsOf: settings, encoding: .utf8))?.contains(ClaudeHooks.file) == true {
            // Without the hook file the leftover hooks do nothing.
            do { try write(command: nil) } catch { self.error = "BOO couldn’t change Claude Code’s settings.json. Its hooks there do nothing now." }
        }
        stop()
    }

    private struct Unreadable: Error {}

    private func write(command: String?) throws {
        let fm = FileManager.default
        let file = settings.resolvingSymlinksInPath() // a settings file kept elsewhere and linked here stays a link
        let before = fm.fileExists(atPath: file.path) ? try String(contentsOf: file, encoding: .utf8) : ""
        guard let after = ClaudeHooks.settings(before, command: command) else { throw Unreadable() }
        guard after != before else { return }
        if !before.isEmpty, !before.contains(ClaudeHooks.file) {
            let backup = file.appendingPathExtension("boo-backup")
            try? fm.removeItem(at: backup)
            try fm.copyItem(at: file, to: backup)
        }
        let mode = (try? fm.attributesOfItem(atPath: file.path))?[.posixPermissions] ?? 0o600
        try Data(after.utf8).write(to: file, options: .atomic)
        try? fm.setAttributes([.posixPermissions: mode], ofItemAtPath: file.path)
    }

    /// Quitting, or disconnected: sessions that wait for an answer fall back to Claude's own prompt.
    func stop() {
        isConnected = false
        try? FileManager.default.removeItem(at: curlFile)
        ticker?.cancel()
        ticker = nil
        let open = waiting.values
        waiting = [:]
        open.forEach { $0.reply(nil) }
        listener?.cancel()
        listener = nil
        board = ClaudeBoard()
        flash = nil
        publish()
    }

    // MARK: Hooks

    private func accept(_ c: NWConnection) {
        ClaudeHookConnection(c, token: token).start { [weak self] link, message, entry in
            guard let self, self.isConnected, let message, !ClaudeHooks.isScripted(entry) else { link.reply(nil); return }
            self.handle(message, link)
        }
    }

    private func handle(_ m: [String: Any], _ link: ClaudeHookConnection) {
        let id = UUID().uuidString
        let (news, hold) = board.hook(m, requestID: id, now: Date())
        if hold {
            waiting[id] = link
            // Answered or cancelled in Claude, or its terminal closed.
            link.onHangUp = { [weak self] in
                guard let self, self.waiting.removeValue(forKey: id) != nil else { return }
                self.board.drop(id)
                self.publish()
            }
            // Just before Claude Code would give up on the hook.
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(ClaudeHooks.answerSeconds - 60))
                self?.release(id, nil)
                self?.publish()
            }
        } else {
            link.reply(nil)
        }
        settle()
        if let news {
            flash = news
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(Self.flashSeconds))
                guard let self, self.flash == news else { return }
                self.flash = nil
                self.publish()
            }
        }
        publish()
        if let told = hold ? alert : news { onAlert(told) }
    }

    /// Lets go of every hook whose request the board no longer has.
    private func settle() {
        let open = Set(board.pending.map(\.request.id))
        for id in waiting.keys where !open.contains(id) { release(id, nil) }
        dismissed.formIntersection(open)
    }

    private func release(_ id: String, _ body: Data?) {
        let link = waiting.removeValue(forKey: id)
        board.drop(id)
        link?.reply(body)
    }

    private func publish() {
        let list = board.view(Date())
        if tasks != list { tasks = list }
        var next = flash
        if let p = board.pending.first(where: { !dismissed.contains($0.request.id) }), let t = list.first(where: { $0.id == p.taskID }) {
            next = ClaudeAlert(kind: .permission, taskID: t.id, title: t.title, folder: t.folder, note: "", request: p.request)
        }
        if alert != next { alert = next }
    }

    func answer(_ requestID: String, _ answer: ClaudeAnswer) {
        guard let p = board.pending.first(where: { $0.request.id == requestID }) else { return }
        release(requestID, ClaudeHooks.decision(answer, p.suggestions))
        publish()
    }

    /// Takes the alert off the notch. A request stays in the tab.
    func dismiss() {
        if let r = alert?.request { dismissed.insert(r.id) } else { flash = nil }
        publish()
    }

    func remove(_ taskID: String) {
        board.remove(taskID)
        settle()
        publish()
    }

    /// Rows whose session was interrupted, or closed without saying so.
    private func prune() {
        let now = Date()
        for t in board.tasks where t.requests.isEmpty && (t.state == .running || t.state == .waiting) {
            var last = t.since
            if let path = board.transcripts[t.id], let f = FileHandle(forReadingAtPath: path) {
                defer { try? f.close() }
                let size = (try? f.seekToEnd()) ?? 0
                try? f.seek(toOffset: size > 65_536 ? size - 65_536 : 0)
                if let tail = try? f.readToEnd(), ClaudeHooks.wasInterrupted(tail: String(decoding: tail, as: UTF8.self), since: t.since) { board.remove(t.id); continue }
                if let changed = (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date { last = max(last, changed) }
            }
            // shortcut: one command that runs silently for over an hour also leaves the list; its "finished" still comes.
            if now.timeIntervalSince(last) > 3600 { board.remove(t.id) }
        }
        settle()
        publish()
    }
}

/// One hook call: a small HTTP POST from curl, answered at once or when the user decides.
@MainActor
final class ClaudeHookConnection {
    private static let maxBody = 8 * 1024 * 1024
    private let conn: NWConnection
    private let token: String
    private var buffer = Data()
    private var head: (length: Int, entry: String)?
    private var delivered = false
    private var finished = false
    private var onMessage: ((ClaudeHookConnection, [String: Any]?, String) -> Void)?
    var onHangUp: () -> Void = {}

    init(_ c: NWConnection, token: String) { conn = c; self.token = token }

    /// The connection keeps itself alive through its own callbacks until it is answered or closed.
    func start(_ done: @escaping (ClaudeHookConnection, [String: Any]?, String) -> Void) {
        onMessage = done
        conn.start(queue: .main)
        receive()
        Task { // curl sends everything at once: a caller that doesn't is not the hook
            try? await Task.sleep(for: .seconds(30))
            if !delivered { close() }
        }
    }

    private func receive() {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 262_144) { data, _, done, error in
            MainActor.assumeIsolated {
                if let data, !self.delivered { self.buffer.append(data) }
                if !self.delivered { self.parse() }
                if done || error != nil {
                    if !self.finished { self.close(); self.onHangUp() }
                } else if !self.finished { self.receive() }
            }
        }
    }

    private func parse() {
        if head == nil {
            guard let end = buffer.range(of: Data("\r\n\r\n".utf8)) else { if buffer.count > 16_384 { close() }; return }
            let lines = String(decoding: buffer[..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
            var fields: [String: String] = [:]
            for l in lines.dropFirst() {
                guard let c = l.firstIndex(of: ":") else { continue }
                fields[l[..<c].lowercased()] = l[l.index(after: c)...].trimmingCharacters(in: .whitespaces)
            }
            guard lines[0].hasPrefix("POST "), let given = fields["x-boo-token"], Self.same(given, token),
                  let n = fields["content-length"].flatMap({ Int($0) }), (0...Self.maxBody).contains(n) else { delivered = true; send("403 Forbidden", nil); return }
            head = (n, fields["x-boo-entry"] ?? "")
            buffer = Data(buffer[end.upperBound...])
        }
        guard let head, buffer.count >= head.length else { return }
        delivered = true
        let message = (try? JSONSerialization.jsonObject(with: buffer.prefix(head.length))) as? [String: Any]
        buffer = Data()
        onMessage?(self, message, head.entry)
        onMessage = nil
    }

    /// Takes the same time wherever the two differ.
    private static func same(_ a: String, _ b: String) -> Bool {
        a.utf8.count == b.utf8.count && zip(a.utf8, b.utf8).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    /// `nil` lets Claude Code carry on as if BOO weren't there.
    func reply(_ body: Data?) { send("200 OK", body) }

    private func send(_ status: String, _ body: Data?) {
        guard !finished else { return }
        finished = true
        let head = "HTTP/1.1 \(status)\r\nContent-Type: application/json\r\nContent-Length: \(body?.count ?? 0)\r\nConnection: close\r\n\r\n"
        conn.send(content: Data(head.utf8) + (body ?? Data()), contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [conn] _ in conn.cancel() })
    }

    private func close() {
        finished = true
        conn.cancel()
    }
}
