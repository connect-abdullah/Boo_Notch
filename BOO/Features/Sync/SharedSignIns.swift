import Foundation

/// Provider sign-ins a paired PC has and this Mac doesn't: enough to read usage, never a refresh token.
final class SharedSignIns: @unchecked Sendable {
    static let shared = SharedSignIns()
    static let waiting = "Updates the next time your PC is nearby."
    private let lock = NSLock()
    private var items: [String: WireSignIn] = [:]

    subscript(id: UsageProviderID) -> WireSignIn? { lock.withLock { items[id.rawValue] } }
    var all: [String: WireSignIn] { lock.withLock { items } }
    func replace(_ new: [String: WireSignIn]) { lock.withLock { items = new } }
}
