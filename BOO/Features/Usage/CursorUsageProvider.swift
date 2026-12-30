import Foundation
import AppKit
import CommonCrypto

/// Cursor plan usage, for the account signed in to the Cursor app.
///
/// Connecting uses the Cursor app's own sign-in: its access token sits in the app's local state database, encrypted
/// with the "Cursor Safe Storage" key in the login keychain (macOS asks once; choose Always Allow). The token is only
/// read, never refreshed or rewritten, and the account's plan usage comes from cursor.com's usage-summary endpoint.
/// Without the app, the `cursor-agent` CLI sign-in still counts as connected, but then no usage can be shown.
@MainActor
final class CursorUsageProvider: UsageProvider {
    let providerID: UsageProviderID = .cursor

    let connection = CLIConnection(
        cliName: "cursor-agent", loginArgs: ["login"], banner: "Signing in to Cursor for BOO…",
        installURL: URL(string: "https://cursor.com/download"),
        hasCredentials: { SharedSignIns.shared[.cursor] != nil || CursorUsageProvider.hasAppSession() },
        signedIn: { cli in
            guard let r = CLITools.run(cli, ["status"]) else { return false }
            let text = String(decoding: r.out, as: UTF8.self).lowercased()
            return !text.contains("not logged in") && text.contains("logged in")
        })

    func connectionStatus() async -> ProviderConnectionStatus {
        await connection.check()
        return connection.state == .connected ? .connected : .needsConfig
    }

    /// Only stops BOO's use of the connection; the Cursor sign-in is left alone.
    func disconnect() async throws { Self.cache.forget(); connection.reset() }

    func openOfficialUsagePage() {
        NSWorkspace.shared.open(URL(string: "https://cursor.com/dashboard")!)
    }

    // MARK: Session from the Cursor app

    private nonisolated static let db = NSHomeDirectory() + "/Library/Application Support/Cursor/User/globalStorage/state.vscdb"
    private nonisolated static let tokenKey = "cursorAuth/accessToken"

    nonisolated static func storedValue(in db: String = db) -> String? {
        let fm = FileManager.default
        guard fm.fileExists(atPath: db) else { return nil }
        func read(_ file: String) -> (status: Int32, out: Data)? { CLITools.run("/usr/bin/sqlite3", ["-readonly", file, "select value from ItemTable where key='\(tokenKey)'"]) }
        var r = read(db)
        // Cursor removes its write-ahead log when it quits, and SQLite can't open such a database read-only unless told that nobody is writing to it.
        if r?.status != 0, !fm.fileExists(atPath: db + "-wal") { r = read(URL(fileURLWithPath: db).absoluteString + "?immutable=1") }
        guard let r, r.status == 0 else { return nil }
        let v = String(decoding: r.out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return v.isEmpty ? nil : v
    }

    /// Signed in to the Cursor app: a token row exists. Nothing is decrypted and no keychain prompt happens here.
    nonisolated static func hasAppSession() -> Bool { storedValue() != nil }

    private final class TokenCache: @unchecked Sendable {
        private let lock = NSLock()
        private var value: (cookie: String, exp: Date)?
        func get() -> String? { lock.lock(); defer { lock.unlock() }; return value.flatMap { $0.exp > Date().addingTimeInterval(60) ? $0.cookie : nil } }
        var expiresAt: Date? { lock.withLock { value?.exp } }
        func set(_ c: String, _ e: Date) { lock.lock(); value = (c, e); lock.unlock() }
        func forget() { lock.lock(); value = nil; lock.unlock() }
    }
    private nonisolated static let cache = TokenCache()

    /// The `WorkosCursorSessionToken` cookie value for the signed-in account; decrypted once, then kept in memory.
    private nonisolated static func sessionCookie() -> String? {
        if let c = cache.get() { return c }
        guard var token = storedValue() else { return nil }
        let prefix = "cursor-safe-storage:v1:"
        if token.hasPrefix(prefix) {
            guard let raw = Data(base64Encoded: String(token.dropFirst(prefix.count))) else { return nil }
            var plain: String?
            for account in ["Cursor Key", "Cursor"] {
                guard let r = CLITools.run("/usr/bin/security", ["find-generic-password", "-s", "Cursor Safe Storage", "-a", account, "-w"], timeout: 120), // macOS may ask for the login password first
                      r.status == 0 else { continue }
                let pw = String(decoding: r.out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                if let p = decrypt(raw, password: pw) { plain = p; break }
            }
            guard let plain else { return nil }
            token = plain
        }
        guard let claims = jwtClaims(token), let sub = claims["sub"] as? String,
              let exp = (claims["exp"] as? NSNumber).map({ Date(timeIntervalSince1970: $0.doubleValue) }), exp > Date().addingTimeInterval(60)
        else { return nil } // an expired app token is renewed by Cursor itself when it is opened
        let user = sub.split(separator: "|").last.map(String.init) ?? sub
        let cookie = "\(user)%3A%3A\(token)"
        cache.set(cookie, exp)
        return cookie
    }

    /// What a paired PC may use, or nil when the Cursor app isn't signed in on this Mac.
    nonisolated static func ownSignIn() -> WireSignIn? {
        guard hasAppSession() else { return nil }
        let cookie = sessionCookie()
        return WireSignIn(token: cookie, exp: cookie == nil ? nil : cache.expiresAt?.epochMs)
    }

    nonisolated static func jwtClaims(_ jwt: String) -> [String: Any]? {
        let parts = jwt.split(separator: ".")
        guard parts.count >= 2 else { return nil }
        var b = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        return Data(base64Encoded: b).flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
    }

    /// Chromium-style safe storage: "v10" + AES-128-CBC, key = PBKDF2-SHA1(password, "saltysalt", 1003), IV = 16 spaces.
    nonisolated static func decrypt(_ raw: Data, password: String) -> String? {
        guard raw.count > 3, raw.prefix(3) == Data("v10".utf8) else { return nil }
        let body = raw.dropFirst(3)
        var key = [UInt8](repeating: 0, count: kCCKeySizeAES128)
        let salt = Array("saltysalt".utf8)
        guard CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), password, password.utf8.count, salt, salt.count,
                                   CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA1), 1003, &key, key.count) == kCCSuccess else { return nil }
        let iv = [UInt8](repeating: 0x20, count: kCCBlockSizeAES128)
        var out = [UInt8](repeating: 0, count: body.count + kCCBlockSizeAES128)
        var n = 0
        let status = body.withUnsafeBytes { CCCrypt(CCOperation(kCCDecrypt), CCAlgorithm(kCCAlgorithmAES), CCOptions(kCCOptionPKCS7Padding),
                                                    key, key.count, iv, $0.baseAddress, body.count, &out, out.count, &n) }
        guard status == kCCSuccess else { return nil }
        return String(bytes: out.prefix(n), encoding: .utf8)
    }

    // MARK: Usage

    private static func empty(_ f: UsageFreshness) -> UsageSnapshot {
        UsageSnapshot(provider: .cursor, accountLabel: nil, planLabel: nil, windows: [], refreshedAt: Date(), sourceKind: .unavailable, freshness: f, statusMessage: nil)
    }

    func refreshUsage() async throws -> UsageSnapshot {
        let shared = SharedSignIns.shared[.cursor]
        let own = shared == nil ? await Task.detached(operation: { Self.sessionCookie() }).value : nil
        guard let cookie = own ?? shared.flatMap({ $0.isUsable() ? $0.token : nil }) else {
            usageLog.info("Cursor: no usable app session")
            return Self.empty(.unavailable)
        }
        var req = URLRequest(url: URL(string: "https://cursor.com/api/usage-summary")!)
        req.timeoutInterval = 15
        req.setValue("WorkosCursorSessionToken=\(cookie)", forHTTPHeaderField: "Cookie")
        guard let (data, resp) = try? await URLSession.shared.data(for: req), let http = resp as? HTTPURLResponse else {
            throw URLError(.notConnectedToInternet) // offline: keep the last good snapshot
        }
        if http.statusCode == 401 || http.statusCode == 403 { Self.cache.forget(); return Self.empty(.unavailable) }
        guard http.statusCode == 200, let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let snap = Self.snapshot(from: obj, now: Date()) else {
            usageLog.info("Cursor usage HTTP \(http.statusCode)")
            return Self.empty(.unavailable)
        }
        return snap
    }

    /// Pure parser (tested): plan usage percentages and the billing-cycle end as the reset.
    nonisolated static func snapshot(from obj: [String: Any], now: Date) -> UsageSnapshot? {
        guard let plan = (obj["individualUsage"] as? [String: Any])?["plan"] as? [String: Any] else { return nil }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        var reset = (obj["billingCycleEnd"] as? String).flatMap { iso.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) }
        if let r = reset, r <= now { reset = nil }
        var windows: [UsageWindow] = []
        for (key, name) in [("totalPercentUsed", "Total"), ("autoPercentUsed", "Auto"), ("apiPercentUsed", "API")] {
            guard let used = (plan[key] as? NSNumber)?.doubleValue else { continue }
            windows.append(UsageWindow(name: name, usedPercent: used, remainingPercent: max(0, 100 - used), usedAmount: nil, limitAmount: nil,
                                       unitLabel: nil, resetsAt: reset))
        }
        guard !windows.isEmpty else { return nil }
        let planName = (obj["membershipType"] as? String).map { $0.replacingOccurrences(of: "_", with: " ").capitalized }
        return UsageSnapshot(provider: .cursor, accountLabel: nil, planLabel: planName, windows: windows, refreshedAt: now,
                             sourceKind: .subscriptionQuota, freshness: .fresh, statusMessage: nil)
    }
}
