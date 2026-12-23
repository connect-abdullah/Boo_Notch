import Foundation

/// Codex subscription limits. Source: the `rate_limits` snapshot Codex itself writes into its local session
/// logs (`~/.codex/sessions/…/rollout-*.jsonl`, `token_count` events: primary/secondary window with
/// used_percent, window_minutes, resets_at). Read-only, no network, no tokens, no API key. The value is as
/// fresh as the last Codex activity, and each window is labelled by its real length, so weekly-only plans work.
@MainActor
final class CodexUsageProvider: UsageProvider {
    let providerID: UsageProviderID = .codex
    private let fm = FileManager.default

    private nonisolated static var codexHome: URL {
        ProcessInfo.processInfo.environment["CODEX_HOME"].map { URL(fileURLWithPath: $0) }
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent(".codex")
    }
    private var sessionsDir: URL { Self.codexHome.appendingPathComponent("sessions") }

    /// `auth.json` is owned by Codex: BOO only reads it and never rewrites or refreshes it.
    private nonisolated static func authTokens() -> (access: String, account: String?)? {
        guard let d = try? Data(contentsOf: codexHome.appendingPathComponent("auth.json")),
              let t = ((try? JSONSerialization.jsonObject(with: d)) as? [String: Any])?["tokens"] as? [String: Any],
              let access = t["access_token"] as? String, !access.isEmpty else { return nil }
        return (access, t["account_id"] as? String)
    }

    /// What a paired PC may use, or nil when Codex isn't signed in on this Mac.
    nonisolated static func ownSignIn() -> WireSignIn? { authTokens().map { WireSignIn(token: $0.access, account: $0.account) } }

    /// Codex's own `login status` is the authority; `codex login` (run in Terminal) is the supported sign-in.
    let connection = CLIConnection(
        cliName: "codex", loginArgs: ["login"], banner: "Signing in to Codex for BOO…",
        installURL: URL(string: "https://developers.openai.com/codex/cli"),
        hasCredentials: { SharedSignIns.shared[.codex] != nil || CodexUsageProvider.authTokens() != nil },
        signedIn: { CLITools.run($0, ["login", "status"])?.status == 0 })

    func connectionStatus() async -> ProviderConnectionStatus {
        await connection.check()
        return connection.state == .connected ? .connected : .needsConfig
    }

    /// Stops BOO reading Codex's local logs. Codex itself stays signed in (BOO never runs `codex logout`).
    func disconnect() async throws { connection.reset() }

    /// Account usage endpoint first (exact and current); the local session log is the offline fallback.
    func refreshUsage() async throws -> UsageSnapshot {
        if let s = SharedSignIns.shared[.codex] {
            if s.isUsable(), let token = s.token, let snap = await Self.fetchFromAPI((token, s.account)) { return snap }
            return UsageSnapshot(provider: .codex, accountLabel: nil, planLabel: nil, windows: [], refreshedAt: Date(), sourceKind: .unavailable, freshness: .stale, statusMessage: SharedSignIns.waiting)
        }
        if let auth = Self.authTokens(), let snap = await Self.fetchFromAPI(auth) { return snap }
        return try await refreshFromLogs()
    }

    private nonisolated static func fetchFromAPI(_ auth: (access: String, account: String?)) async -> UsageSnapshot? {
        var req = URLRequest(url: URL(string: "https://chatgpt.com/backend-api/wham/usage")!)
        req.timeoutInterval = 15
        req.setValue("Bearer \(auth.access)", forHTTPHeaderField: "Authorization")
        if let a = auth.account { req.setValue(a, forHTTPHeaderField: "ChatGPT-Account-Id") }
        guard let (data, resp) = try? await URLSession.shared.data(for: req), (resp as? HTTPURLResponse)?.statusCode == 200,
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        return snapshot(fromAPI: obj, now: Date())
    }

    /// Pure parser (tested): `rate_limit.primary_window` / `secondary_window` -> windows labelled by their real length.
    nonisolated static func snapshot(fromAPI obj: [String: Any], now: Date) -> UsageSnapshot? {
        guard let limit = obj["rate_limit"] as? [String: Any] else { return nil }
        var windows: [UsageWindow] = []
        for key in ["primary_window", "secondary_window"] {
            guard let w = limit[key] as? [String: Any], let used = (w["used_percent"] as? NSNumber)?.doubleValue else { continue }
            let minutes = (w["limit_window_seconds"] as? NSNumber).map { $0.intValue / 60 }
            let reset = (w["reset_at"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue) }
                ?? (w["reset_after_seconds"] as? NSNumber).map { now.addingTimeInterval($0.doubleValue) }
            windows.append(UsageWindow(name: UsageWindow.periodName(minutes: minutes), usedPercent: used, remainingPercent: max(0, 100 - used),
                                       usedAmount: nil, limitAmount: nil, unitLabel: nil, resetsAt: reset, periodMinutes: minutes))
        }
        guard !windows.isEmpty else { return nil }
        return UsageSnapshot(provider: .codex, accountLabel: nil, planLabel: (obj["plan_type"] as? String)?.capitalized, windows: windows,
                             refreshedAt: now, sourceKind: .subscriptionQuota, freshness: .fresh, statusMessage: nil)
    }

    private func refreshFromLogs() async throws -> UsageSnapshot {
        guard fm.fileExists(atPath: sessionsDir.path) else {
            usageLog.info("Codex: no local session logs yet")
            return Self.empty("no sessions")
        }
        for file in newestRollouts(limit: 8) {
            if let snap = Self.snapshot(fromTail: tail(of: file), fileDate: modDate(file), now: Date()) { return snap }
        }
        usageLog.info("Codex: no rate-limit snapshot in recent sessions")
        return Self.empty("no limits yet")
    }

    private static func empty(_ msg: String) -> UsageSnapshot {
        UsageSnapshot(provider: .codex, accountLabel: nil, planLabel: nil, windows: [], refreshedAt: Date(), sourceKind: .unavailable, freshness: .unavailable, statusMessage: msg)
    }

    private func modDate(_ u: URL) -> Date { ((try? fm.attributesOfItem(atPath: u.path))?[.modificationDate] as? Date) ?? Date() }

    /// Date-ordered layout is YYYY/MM/DD/rollout-<timestamp>.jsonl, so name order is time order.
    private func newestRollouts(limit: Int) -> [URL] {
        func children(_ u: URL) -> [URL] {
            ((try? fm.contentsOfDirectory(at: u, includingPropertiesForKeys: nil)) ?? []).sorted { $0.lastPathComponent > $1.lastPathComponent }
        }
        var out: [URL] = []
        outer: for y in children(sessionsDir) { for m in children(y) { for d in children(m) {
            for f in children(d) where f.pathExtension == "jsonl" { out.append(f); if out.count >= limit { break outer } }
        } } }
        return out
    }

    private func tail(of url: URL, bytes: UInt64 = 2_000_000) -> String {
        guard let h = try? FileHandle(forReadingFrom: url) else { return "" }
        defer { try? h.close() }
        guard let size = try? h.seekToEnd() else { return "" }
        try? h.seek(toOffset: size > bytes ? size - bytes : 0)
        return String(decoding: (try? h.readToEnd()) ?? Data(), as: UTF8.self)
    }

    /// Pure parser (tested): newest `token_count` event that carries rate limits.
    static func snapshot(fromTail text: String, fileDate: Date, now: Date) -> UsageSnapshot? {
        for line in text.split(separator: "\n").reversed() where line.contains("\"rate_limits\"") && line.contains("token_count") {
            guard let obj = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any],
                  let payload = obj["payload"] as? [String: Any],
                  let limits = payload["rate_limits"] as? [String: Any] else { continue }
            let captured = (obj["timestamp"] as? String).flatMap(parseDate) ?? fileDate
            var windows: [UsageWindow] = []
            var reset = false
            for key in ["primary", "secondary"] {
                guard let w = limits[key] as? [String: Any], let used = (w["used_percent"] as? NSNumber)?.doubleValue else { continue }
                let minutes = (w["window_minutes"] as? NSNumber)?.intValue
                let resetAt = (w["resets_at"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue) }
                let name = UsageWindow.periodName(minutes: minutes)
                if let resetAt, resetAt <= now {
                    // The window rolled over after the last Codex reply: real usage is unknown, never assume 0%.
                    reset = true
                    windows.append(UsageWindow(name: name, usedPercent: nil, remainingPercent: nil, usedAmount: nil, limitAmount: nil, unitLabel: nil, resetsAt: nil, periodMinutes: minutes))
                } else {
                    windows.append(UsageWindow(name: name, usedPercent: used, remainingPercent: max(0, 100 - used), usedAmount: nil, limitAmount: nil, unitLabel: nil, resetsAt: resetAt, periodMinutes: minutes))
                }
            }
            guard !windows.isEmpty else { continue }
            let plan = (limits["plan_type"] as? String)?.capitalized
            let stale = now.timeIntervalSince(captured) > 900
            return UsageSnapshot(provider: .codex, accountLabel: nil, planLabel: plan, windows: windows, refreshedAt: captured, sourceKind: .subscriptionQuota,
                                 freshness: stale ? .stale : .fresh,
                                 statusMessage: nil)
        }
        return nil
    }

    private static func parseDate(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }
}
