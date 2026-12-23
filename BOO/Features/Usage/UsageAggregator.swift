import Foundation
import Combine
import AppKit

/// Normalised usage for every provider. Codex and Cursor read local files; Claude queries the account's usage once enabled.
@MainActor
final class UsageAggregator: ObservableObject {
    let codex = CodexUsageProvider()
    let claude = ClaudeUsageProvider()
    let cursor = CursorUsageProvider()
    private let preferences: AppPreferences
    private var timer: Timer?
    private var lastRefresh = Date.distantPast
    private var activeObserver: Any?

    @Published private(set) var snapshots: [UsageProviderID: UsageSnapshot] = [:]

    init(preferences: AppPreferences) {
        self.preferences = preferences
        timer = Timer.scheduledTimer(withTimeInterval: 120, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.refreshAll() }
        }
        timer?.tolerance = 30
        activeObserver = NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                guard let self, Date().timeIntervalSince(self.lastRefresh) > 20 else { return }
                await self.refreshAll()
            }
        }
    }

    func refreshAll() async {
        guard preferences.isOn(.usageMeters) else { return }
        lastRefresh = Date()
        for provider in [codex as UsageProvider, claude as UsageProvider, cursor as UsageProvider] {
            // A provider the user hasn't connected is never queried (Claude's refresh touches the keychain and network).
            guard isEnabled(provider.providerID) else { snapshots[provider.providerID] = nil; continue }
            // A failed refresh keeps the last good snapshot instead of blanking the meter.
            if let snap = try? await provider.refreshUsage() {
                if let m = snap.statusMessage { usageLog.info("\(provider.providerID.rawValue): \(m)") }
                // A transient miss (expired token, offline, an odd response) must not blank a meter that was fine
                // moments ago: keep the last good reading for half an hour. Sign-out still shows at once.
                let id = provider.providerID
                if snap.windows.isEmpty, snap.freshness != .setupRequired, let old = snapshots[id], !old.windows.isEmpty,
                   Date().timeIntervalSince(old.refreshedAt) < 1800 { continue }
                snapshots[id] = snap
            }
        }
    }

    func connection(for id: UsageProviderID) -> CLIConnection {
        switch id {
        case .claude: return claude.connection
        case .codex: return codex.connection
        case .cursor: return cursor.connection
        }
    }

    /// Marks a provider connected: from now on it is refreshed and shown.
    func connect(_ id: UsageProviderID) {
        setEnabled(id, true)
        Task { await refreshAll() }
    }

    /// Stops syncing, drops the cached usage and the in-memory connection state. Credentials that belong to the
    /// provider's own tool are left alone, so nothing unrelated gets signed out.
    func disconnect(_ id: UsageProviderID) async {
        setEnabled(id, false)
        snapshots[id] = nil
        switch id {
        case .claude: try? await claude.disconnect()
        case .codex: try? await codex.disconnect()
        case .cursor: try? await cursor.disconnect()
        }
    }

    private func setEnabled(_ id: UsageProviderID, _ on: Bool) {
        switch id {
        case .claude: preferences.showClaudeMeter = on
        case .codex: preferences.showCodexMeter = on
        case .cursor: preferences.showCursorMeter = on
        }
    }

    func isEnabled(_ id: UsageProviderID) -> Bool {
        switch id {
        case .codex: return preferences.showCodexMeter
        case .claude: return preferences.showClaudeMeter
        case .cursor: return preferences.showCursorMeter
        }
    }

    /// What this Mac can share: the providers connected here with their own sign-in, not ones that came from a PC.
    func ownSignIns() async -> [String: WireSignIn] {
        guard preferences.isOn(.usageMeters) else { return [:] }
        let on = Set(UsageProviderID.allCases.filter { isEnabled($0) && SharedSignIns.shared[$0] == nil })
        return await Task.detached(priority: .utility) {
            var out: [String: WireSignIn] = [:]
            if on.contains(.claude) { out["claude"] = ClaudeUsageProvider.ownSignIn() }
            if on.contains(.codex) { out["codex"] = CodexUsageProvider.ownSignIn() }
            if on.contains(.cursor) { out["cursor"] = CursorUsageProvider.ownSignIn() }
            return out
        }.value
    }

    /// Takes the PC's sign-ins for providers this Mac isn't signed in to itself, and shows their meters the first time.
    /// One the PC no longer lists goes away again, with its meter.
    func adoptSignIns(_ theirs: [String: WireSignIn]) async -> (added: [String], removed: [String]) {
        let old = SharedSignIns.shared.all
        guard !theirs.isEmpty || !old.isEmpty else { return ([], []) }
        let own: Set<UsageProviderID> = await Task.detached(priority: .utility) {
            var s = Set<UsageProviderID>()
            if ClaudeUsageProvider.hasCredentials() { s.insert(.claude) }
            if CodexUsageProvider.ownSignIn() != nil { s.insert(.codex) }
            if CursorUsageProvider.hasAppSession() { s.insert(.cursor) }
            return s
        }.value
        var next: [String: WireSignIn] = [:], added: [String] = [], removed: [String] = []
        for id in UsageProviderID.allCases {
            let key = id.rawValue
            if let s = theirs[key], !own.contains(id) {
                next[key] = s.token != nil ? s : (old[key] ?? s)
                if old[key] == nil, !isEnabled(id) { setEnabled(id, true); added.append(key) }
            } else if old[key] != nil { removed.append(key) }
        }
        SharedSignIns.shared.replace(next)
        for id in removed.compactMap(UsageProviderID.init(rawValue:)) where !own.contains(id) { await disconnect(id) }
        if next != old { Task { await refreshAll() } }
        return (added, removed)
    }

    /// Only providers switched on in Settings, in a stable order.
    func visibleSnapshots() -> [UsageSnapshot] {
        [UsageProviderID.claude, .cursor, .codex].filter(isEnabled).compactMap { snapshots[$0] }
    }
}
