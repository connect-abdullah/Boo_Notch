import Foundation
import AppKit

/// Claude Code subscription limits (5-hour session + weekly), for the signed-in claude.ai account.
///
/// Connecting uses Claude Code's own sign-in (`claude auth login`, run in Terminal); BOO never sees a password.
/// Usage is read with the access token Claude Code keeps in the login keychain, from Anthropic's usage endpoint
/// for subscription limits. That endpoint is not publicly documented, so a failure shows as "unavailable" rather
/// than a made-up number. BOO never refreshes or rewrites the token itself (an expired one is renewed by asking
/// Claude Code, see `renewedToken`) and never logs it.
@MainActor
final class ClaudeUsageProvider: UsageProvider {
    let providerID: UsageProviderID = .claude

    let connection = CLIConnection(
        cliName: "claude", extraPaths: [NSHomeDirectory() + "/.claude/local/claude"], loginArgs: ["auth", "login"],
        banner: "Signing in to Claude Code for BOO…", installURL: URL(string: "https://claude.com/product/claude-code"),
        installCommand: "curl -fsSL https://claude.ai/install.sh | bash",
        hasCredentials: { SharedSignIns.shared[.claude] != nil || ClaudeUsageProvider.hasCredentials() }, signedIn: { ClaudeUsageProvider.isSignedIn($0) })

    init() { Self.removeLegacyStatusLine() }

    func connectionStatus() async -> ProviderConnectionStatus {
        await connection.check()
        return connection.state == .connected ? .connected : .needsConfig
    }

    /// Stops BOO's use of the sign-in and forgets the in-memory token. Claude Code itself stays signed in:
    /// signing it out would also break the user's terminal sessions, so BOO never does that.
    func disconnect() async throws {
        ClaudeCredentialReader.shared.forget()
        connection.reset()
    }

    /// `claude auth status` is Claude Code's own answer. Only a claude.ai subscription login counts, because API-key
    /// accounts have no subscription limits. Older CLIs without the command fall back to the keychain item existing.
    nonisolated static func isSignedIn(_ cli: String) -> Bool {
        if let r = CLITools.run(cli, ["auth", "status"]),
           let obj = (try? JSONSerialization.jsonObject(with: r.out)) as? [String: Any],
           let loggedIn = obj["loggedIn"] as? Bool {
            return loggedIn && (obj["authMethod"] as? String ?? "claude.ai") == "claude.ai"
        }
        // No -w: this checks that the item exists without reading the secret.
        return CLITools.run("/usr/bin/security", ["find-generic-password", "-s", "Claude Code-credentials"])?.status == 0
    }

    /// Claude Code's credentials file (`$CLAUDE_CONFIG_DIR` or `~/.claude`), then its login-keychain item.
    private nonisolated static var credentialsFile: URL {
        let dir = ProcessInfo.processInfo.environment["CLAUDE_CONFIG_DIR"].flatMap { $0.isEmpty ? nil : $0 } ?? NSHomeDirectory() + "/.claude"
        return URL(fileURLWithPath: dir).appendingPathComponent(".credentials.json")
    }

    private nonisolated static func oauth(from data: Data) -> [String: Any]? {
        ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["claudeAiOauth"] as? [String: Any]
    }

    /// Signed in without asking anyone: the file holds a subscription login, or the keychain item exists (no -w, so no prompt).
    nonisolated static func hasCredentials() -> Bool {
        if let d = try? Data(contentsOf: credentialsFile), oauth(from: d)?["accessToken"] is String { return true }
        return CLITools.run("/usr/bin/security", ["find-generic-password", "-s", "Claude Code-credentials"])?.status == 0
    }

    /// What a paired PC may use, or nil when Claude Code isn't signed in on this Mac.
    nonisolated static func ownSignIn() -> WireSignIn? {
        guard hasCredentials() else { return nil }
        let token = keychainToken()
        return WireSignIn(token: token, exp: token == nil ? nil : ClaudeCredentialReader.shared.expiresAt.epochMs)
    }

    private nonisolated static func keychainToken() -> String? {
        ClaudeCredentialReader.shared.accessToken {
            var payload = try? Data(contentsOf: credentialsFile)
            if payload.flatMap({ oauth(from: $0) }) == nil {
                guard let r = CLITools.run("/usr/bin/security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"]), r.status == 0 else { return nil }
                payload = r.out
            }
            guard let payload, let oauth = oauth(from: payload), let token = oauth["accessToken"] as? String else { return nil }
            let exp = (oauth["expiresAt"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }
            if let exp, exp <= Date() { return nil }
            return (token, exp)
        }
    }

    // MARK: Usage

    private struct Unreachable: Error {}

    /// Last time BOO asked Claude Code to renew its token; renewal starts a CLI process, so it runs at most every 10 minutes.
    private var lastRenewal = Date.distantPast

    /// Claude Code renews its token only while it runs, so after a few idle hours the stored one has expired.
    /// `/usage` is a local command (no model call, no usage spent) that makes Claude Code renew and save a fresh token;
    /// `auth status` only reports and never renews. BOO still never touches the refresh token itself.
    private func renewedToken(_ cli: String) async -> String? {
        guard Date().timeIntervalSince(lastRenewal) > 600 else { return nil }
        lastRenewal = Date()
        return await Task.detached(priority: .utility) { () -> String? in
            ClaudeCredentialReader.shared.forget()
            _ = CLITools.run(cli, ["-p", "/usage"], timeout: 60)
            return Self.keychainToken()
        }.value
    }

    private static func fetchUsage(_ token: String) async -> (Data, HTTPURLResponse)? {
        var req = URLRequest(url: URL(string: "https://api.anthropic.com/api/oauth/usage")!)
        req.timeoutInterval = 15
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("oauth-2025-04-20", forHTTPHeaderField: "anthropic-beta")
        guard let (data, resp) = try? await URLSession.shared.data(for: req), let http = resp as? HTTPURLResponse else { return nil }
        return (data, http)
    }

    func refreshUsage() async throws -> UsageSnapshot {
        if let s = SharedSignIns.shared[.claude] {
            connection.mark(.connected)
            guard s.isUsable(), let token = s.token else { return Self.empty(.stale, SharedSignIns.waiting) }
            guard let (data, http) = await Self.fetchUsage(token) else { throw Unreachable() }
            guard http.statusCode == 200, let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return Self.empty(.stale, SharedSignIns.waiting) }
            return Self.snapshot(from: Self.normalize(obj), capturedAt: Date(), now: Date())
        }
        guard let cli = await connection.cliPath() else {
            connection.mark(.notInstalled)
            return Self.empty(.setupRequired, "Claude Code isn’t installed.")
        }
        var token = await Task.detached(operation: { Self.keychainToken() }).value
        if token == nil { token = await renewedToken(cli) }
        guard let token else {
            let signedIn = await Task.detached(operation: { Self.isSignedIn(cli) }).value
            connection.mark(signedIn ? .connected : .signedOut)
            usageLog.info("Claude token unavailable (signedIn=\(signedIn))")
            return Self.empty(signedIn ? .unavailable : .setupRequired, "no token")
        }
        guard var (data, http) = await Self.fetchUsage(token) else {
            throw Unreachable() // offline: keep the last good snapshot
        }
        // A token can be rejected before its stated expiry (renewed elsewhere, revoked): renew once and retry.
        if http.statusCode == 401 || http.statusCode == 403, let fresh = await renewedToken(cli), fresh != token,
           let retry = await Self.fetchUsage(fresh) {
            (data, http) = retry
        }
        if http.statusCode == 401 || http.statusCode == 403 {
            ClaudeCredentialReader.shared.forget()
            connection.mark(.signedOut)
            return Self.empty(.setupRequired, "unauthorized")
        }
        guard http.statusCode == 200, let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            usageLog.info("Claude usage HTTP \(http.statusCode)")
            return Self.empty(.unavailable, "http \(http.statusCode)")
        }
        connection.mark(.connected)
        return Self.snapshot(from: Self.normalize(obj), capturedAt: Date(), now: Date())
    }

    /// Reshapes the endpoint's `{five_hour: {utilization, resets_at ISO}, seven_day: …}` into the parser's `rate_limits` form.
    private static func normalize(_ obj: [String: Any]) -> Data {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        var limits: [String: Any] = [:]
        for key in ["five_hour", "seven_day"] {
            guard let w = obj[key] as? [String: Any], let used = w["utilization"] as? NSNumber else { continue }
            var m: [String: Any] = ["used_percentage": used]
            if let s = w["resets_at"] as? String, let d = iso.date(from: s) ?? ISO8601DateFormatter().date(from: s) {
                m["resets_at"] = d.timeIntervalSince1970
            }
            limits[key] = m
        }
        return (try? JSONSerialization.data(withJSONObject: ["rate_limits": limits])) ?? Data()
    }

    private static func empty(_ f: UsageFreshness, _ msg: String) -> UsageSnapshot {
        UsageSnapshot(provider: .claude, accountLabel: nil, planLabel: nil, windows: [], refreshedAt: Date(), sourceKind: .unavailable, freshness: f, statusMessage: msg)
    }

    /// Pure parser (tested). A window whose reset time has passed is dropped, never shown as 0%.
    static func snapshot(from data: Data, capturedAt: Date, now: Date) -> UsageSnapshot {
        let limits = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["rate_limits"] as? [String: Any]
        var windows: [UsageWindow] = []
        for (key, name, minutes) in [("five_hour", "5-hour session", 300), ("seven_day", "Weekly", 10_080)] {
            guard let w = limits?[key] as? [String: Any], let used = (w["used_percentage"] as? NSNumber)?.doubleValue else { continue }
            let reset = (w["resets_at"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue) }
            if let reset, reset <= now { continue }
            windows.append(UsageWindow(name: name, usedPercent: used, remainingPercent: max(0, 100 - used), usedAmount: nil, limitAmount: nil,
                                       unitLabel: nil, resetsAt: reset, periodMinutes: minutes))
        }
        guard !windows.isEmpty else {
            return UsageSnapshot(provider: .claude, accountLabel: nil, planLabel: nil, windows: [], refreshedAt: capturedAt, sourceKind: .unavailable,
                                 freshness: .unavailable, statusMessage: "Claude reported no active subscription limits (API-key accounts have none; a window may have just reset).")
        }
        let stale = now.timeIntervalSince(capturedAt) > 900
        return UsageSnapshot(provider: .claude, accountLabel: nil, planLabel: "Subscription", windows: windows, refreshedAt: capturedAt, sourceKind: .subscriptionQuota,
                             freshness: stale ? .stale : .fresh, statusMessage: stale ? "Updates while Claude Code is in use." : nil)
    }

    // MARK: Cleanup of the retired status-line script

    /// Older BOO builds added a status-line script to ~/.claude/settings.json. That mechanism is gone: undo exactly
    /// what it added (only if the entry still points at BOO's script) and delete its files.
    private nonisolated static func removeLegacyStatusLine() {
        let fm = FileManager.default
        let dir = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/BOO")
        let script = dir.appendingPathComponent("claude-statusline.sh")
        let settings = fm.homeDirectoryForCurrentUser.appendingPathComponent(".claude/settings.json")
        if let data = try? Data(contentsOf: settings),
           var root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
           let sl = root["statusLine"] as? [String: Any], (sl["command"] as? String)?.contains("BOO/claude-statusline.sh") == true {
            root["statusLine"] = nil
            if let out = try? JSONSerialization.data(withJSONObject: root, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]) {
                try? out.write(to: settings, options: .atomic)
            }
        }
        try? fm.removeItem(at: script)
        try? fm.removeItem(at: dir.appendingPathComponent("claude-rate-limits.json"))
    }
}
