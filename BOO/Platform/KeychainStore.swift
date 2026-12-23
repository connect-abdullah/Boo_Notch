import Foundation
import Security

enum KeychainError: Error {
    case unexpectedStatus(OSStatus)
    case noData
}

/// The single doorway to BOO's own Keychain items. Every read is cached for the life of the app, so the same
/// secret is never fetched twice (each fetch of an item whose access list doesn't match this build prompts again,
/// which is what produced the 6-7 prompts: several items, each read repeatedly by several views).
final class KeychainStore: @unchecked Sendable {
    private let service: String
    private let lock = NSLock()
    private var cache: [String: String?] = [:]

    init(service: String = "app.boo.companion") {
        self.service = service
    }

    func set(_ value: String, account: String) throws {
        let data = Data(value.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        lock.lock(); cache[account] = .some(value); lock.unlock()
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        let status = SecItemAdd(add as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError.unexpectedStatus(status) }
    }

    func get(account: String) throws -> String {
        lock.lock()
        let hit = cache[account]
        lock.unlock()
        if let hit {
            guard let value = hit else { throw KeychainError.noData }
            return value
        }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        guard status == errSecSuccess else {
            if status == errSecItemNotFound {
                lock.lock(); cache[account] = .some(nil); lock.unlock() // remember "absent" too
                throw KeychainError.noData
            }
            throw KeychainError.unexpectedStatus(status) // denied/failed: not cached, the user may allow later
        }
        guard let data = item as? Data, let string = String(data: data, encoding: .utf8) else {
            throw KeychainError.noData
        }
        lock.lock(); cache[account] = .some(string); lock.unlock()
        return string
    }

    func delete(account: String) throws {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        lock.lock(); cache[account] = .some(nil); lock.unlock()
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainError.unexpectedStatus(status)
        }
    }

    func getOptional(account: String) -> String? {
        try? get(account: account)
    }
}

/// The Claude Code sign-in token belongs to Claude Code, not BOO, so it is only ever read (never written), once,
/// and kept in memory until it expires. One read means one macOS prompt, however many refreshes follow.
final class ClaudeCredentialReader: @unchecked Sendable {
    static let shared = ClaudeCredentialReader()
    private let lock = NSLock()
    private var token: String?
    private var expiry: Date = .distantPast

    func accessToken(read: () -> (token: String, expiresAt: Date?)?) -> String? {
        lock.lock(); defer { lock.unlock() }
        if let token, expiry > Date().addingTimeInterval(60) { return token }
        guard let fresh = read() else { return nil }
        token = fresh.token
        expiry = fresh.expiresAt ?? Date().addingTimeInterval(300)
        return fresh.token
    }

    var expiresAt: Date { lock.withLock { expiry } }

    func forget() {
        lock.lock(); token = nil; expiry = .distantPast; lock.unlock()
    }
}
