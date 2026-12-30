import Combine
import Foundation
import Security
import SwiftData

/// Keeps this Mac and its paired PCs the same: tasks, notes, focus history, calendar links, provider sign-ins and
/// Apple Reminders. The Mac merges what a PC sends into its own data and answers with the result.
@MainActor
final class SyncService: ObservableObject {
    struct Code: Equatable { let code: PairingCode; let expires: Date }

    @Published private(set) var peers: [SyncPeer] = []
    @Published private(set) var connected: Set<String> = []
    @Published private(set) var lastSync: Date?
    @Published private(set) var pairing: Code?
    @Published private(set) var error: String?

    private struct Saved: Codable {
        var deleted: [String: Double] = [:]
        var feedStamps: [String: Double] = [:]
        /// PC reminder id → the Apple reminder made from it, so a repeated request never makes a second one.
        var added: [String: String] = [:]
        var autoMeters: [String] = []
        var lastSync: Double?
    }
    private var saved: Saved { didSet { if let d = try? JSONEncoder().encode(saved) { defaults.set(d, forKey: "boo.sync.data") } } }

    private let context: ModelContext
    private let tasks: TaskService
    private let notepad: NotepadService
    private let calendar: CalendarSyncService
    private let usage: UsageAggregator
    private let preferences: AppPreferences
    private let keychain: KeychainStore
    private let defaults: UserDefaults
    private let server: SyncServer
    private var pairingFailures = 0
    private var signIns: [String: WireSignIn] = [:]
    /// Reminders and sign-ins are read once before the first answer, so a PC never takes "not read yet" for "none".
    private var preparation: Task<Void, Never>?
    private var cancellables = Set<AnyCancellable>()

    private static let peersAccount = "sync.peers", signInsAccount = "sync.signIns", onKey = "boo.sync.on"

    init(context: ModelContext, tasks: TaskService, notepad: NotepadService, calendar: CalendarSyncService, usage: UsageAggregator,
         preferences: AppPreferences, keychain: KeychainStore, defaults: UserDefaults = .standard, port: UInt16 = SyncWire.port) {
        self.context = context
        self.tasks = tasks
        self.notepad = notepad
        self.calendar = calendar
        self.usage = usage
        self.preferences = preferences
        self.keychain = keychain
        self.defaults = defaults
        server = SyncServer(port: port)
        saved = defaults.data(forKey: "boo.sync.data").flatMap { try? JSONDecoder().decode(Saved.self, from: $0) } ?? Saved()
        lastSync = saved.lastSync.map(Date.init(epochMs:))
        wire()
    }

    /// Nothing is opened, and the Keychain isn't touched, until a PC has been paired.
    func start() {
        guard defaults.bool(forKey: Self.onKey) else { return }
        peers = keychain.getOptional(account: Self.peersAccount).flatMap { try? JSONDecoder().decode([SyncPeer].self, from: Data($0.utf8)) } ?? []
        guard !peers.isEmpty else {
            error = "macOS didn’t let BOO read its pairing from the Keychain. Restart BOO and choose Always Allow, or pair again."
            return
        }
        if let json = keychain.getOptional(account: Self.signInsAccount), let s = try? JSONDecoder().decode([String: WireSignIn].self, from: Data(json.utf8)) {
            SharedSignIns.shared.replace(s)
        }
        server.start()
    }

    private func wire() {
        server.key = { [weak self] id in self?.peers.first { $0.id == id }?.key }
        server.pairingSecret = { [weak self] in self?.pairing.flatMap { $0.expires > Date() ? $0.code.secret : nil } }
        server.onPairingFailed = { [weak self] in
            guard let self else { return }
            self.pairingFailures += 1
            if self.pairingFailures >= 10 { self.cancelPairing() } // someone is guessing
        }
        server.onPaired = { [weak self] name in self?.addPeer(name: name) }
        server.onSync = { [weak self] peer, state in await self?.round(peer: peer, state) }
        server.onRemoved = { [weak self] id in self?.remove(id) }
        server.onListening = { [weak self] e in self?.error = e }
        server.onConnectionsChanged = { [weak self] in
            guard let self else { return }
            let before = self.connected
            self.connected = self.server.connectedPeers
            if before.isEmpty, !self.connected.isEmpty { self.preparation = Task { await self.prepare() } }
        }
        tasks.onDelete = { [weak self] ids in
            guard let self, !self.peers.isEmpty else { return }
            for id in ids { self.saved.deleted[id.uuidString.lowercased()] = Date().epochMs }
        }
        calendar.onFeedChanged = { [weak self] slot in
            guard let self, !self.peers.isEmpty else { return }
            self.saved.feedStamps[slot.rawValue] = Date().epochMs
        }
        Publishers.MergeMany(
            tasks.$tasks.map { _ in () }.eraseToAnyPublisher(),
            notepad.objectWillChange.map { _ in () }.eraseToAnyPublisher(),
            calendar.$feedSlots.map { _ in () }.eraseToAnyPublisher(),
            calendar.reminders.$items.map { _ in () }.eraseToAnyPublisher(),
            // Which reminders the card lists also depends on this setting and on the day, which macOS announces on a background thread.
            preferences.$remindersTodayOnly.map { _ in () }.eraseToAnyPublisher(),
            NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: DispatchQueue.main).map { _ in () }.eraseToAnyPublisher())
            .throttle(for: .seconds(1), scheduler: DispatchQueue.main, latest: true)
            .sink { [weak self] in MainActor.assumeIsolated { self?.announce() } }
            .store(in: &cancellables)
        usage.$snapshots.dropFirst().sink { [weak self] _ in Task { @MainActor in await self?.refreshSignIns() } }.store(in: &cancellables)
        preferences.$enabledReminderListIDs.dropFirst().sink { [weak self] ids in
            Task { @MainActor in if self?.connected.isEmpty == false { await self?.calendar.reminders.reload(listIDs: ids) } }
        }.store(in: &cancellables)
    }

    // MARK: Pairing

    func startPairing() {
        guard let ip = SyncServer.addresses().first else {
            error = "This Mac isn’t on a network. Join the same Wi-Fi as your PC first."
            return
        }
        error = nil
        pairingFailures = 0
        pairing = Code(code: PairingCode(address: ip.split(separator: ".").compactMap { UInt8($0) }, secret: Self.random(6)), expires: Date().addingTimeInterval(600))
        server.start()
    }

    func cancelPairing() {
        pairing = nil
        if peers.isEmpty { server.stop() }
    }

    private static func random(_ n: Int) -> Data {
        var d = Data(count: n)
        let status = d.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, n, $0.baseAddress!) }
        precondition(status == errSecSuccess, "no secure random numbers")
        return d
    }

    private func addPeer(name: String) -> SyncPeer? {
        let peer = SyncPeer(id: UUID().uuidString.lowercased(), name: name, key: Self.random(32))
        guard savePeers(peers + [peer]) else {
            error = "macOS wouldn’t save the pairing in the Keychain."
            return nil
        }
        pairing = nil
        return peer
    }

    @discardableResult
    private func savePeers(_ list: [SyncPeer]) -> Bool {
        do {
            if list.isEmpty { try keychain.delete(account: Self.peersAccount) }
            else { try keychain.set(String(decoding: JSONEncoder().encode(list), as: UTF8.self), account: Self.peersAccount) }
        } catch { return false }
        defaults.set(!list.isEmpty, forKey: Self.onKey)
        peers = list
        return true
    }

    /// Forgets a PC. With the last one go the sign-ins it shared; tasks, notes and links stay on both.
    func remove(_ id: String) {
        guard peers.contains(where: { $0.id == id }) else { return }
        savePeers(peers.filter { $0.id != id })
        server.remove(id)
        guard peers.isEmpty else { return }
        for id in saved.autoMeters.compactMap(UsageProviderID.init(rawValue:)) { Task { await usage.disconnect(id) } }
        SharedSignIns.shared.replace([:])
        try? keychain.delete(account: Self.signInsAccount)
        saved = Saved()
        lastSync = nil
        server.stop()
    }

    func removeAll() { peers.map(\.id).forEach(remove) }

    // MARK: State

    private func prepare() async {
        if preferences.isOn(.reminders) { await calendar.reminders.reload(listIDs: preferences.enabledReminderListIDs) }
        await refreshSignIns()
    }

    /// Reading a sign-in can start a helper process, so it happens when usage refreshes, not on every change.
    private func refreshSignIns() async {
        guard !connected.isEmpty else { return }
        signIns = await usage.ownSignIns()
        announce()
    }

    private func announce() {
        guard !connected.isEmpty, let d = fingerprint() else { return }
        server.announce(d)
    }

    private func fingerprint() -> Data? {
        let e = JSONEncoder()
        e.outputFormatting = .sortedKeys
        return try? e.encode(localState())
    }

    func localState() -> WireState {
        let all = (try? context.fetch(FetchDescriptor<TaskItem>(sortBy: [SortDescriptor(\.createdAt)]))) ?? []
        let notes = (try? context.fetch(FetchDescriptor<DailyNote>(sortBy: [SortDescriptor(\.dayKey)]))) ?? []
        let sessions = (try? context.fetch(FetchDescriptor<FocusSessionRecord>(sortBy: [SortDescriptor(\.startedAt)]))) ?? []
        let reminders = calendar.reminders
        return WireState(
            tasks: Lossy(all.map(WireTask.init)),
            deleted: saved.deleted,
            fed: Dictionary(((try? context.fetch(FetchDescriptor<FedTask>())) ?? []).map { ($0.id.uuidString.lowercased(), $0.completedAt.epochMs) }, uniquingKeysWith: max),
            notes: Lossy(notes.map { WireNote(dayKey: $0.dayKey, content: $0.content, updatedAt: $0.updatedAt.epochMs, base: nil) }),
            sessions: Lossy(sessions.filter { $0.status == .completed || $0.status == .interrupted }.map(WireSession.init)),
            feeds: Dictionary(uniqueKeysWithValues: ICSSlot.allCases.map { ($0.rawValue, feed($0)) }),
            signIns: signIns,
            reminders: preferences.isOn(.reminders) && reminders.status == "connected" ? preferences.listed(reminders.items).map {
                WireReminder(id: $0.id, title: $0.title, isCompleted: $0.isCompleted, dueAt: $0.due?.epochMs, hasTime: $0.hasTime)
            } : nil)
    }

    private func feed(_ slot: ICSSlot) -> WireFeed { WireFeed(url: calendar.ics.feedURL(slot), at: saved.feedStamps[slot.rawValue] ?? 0) }

    // MARK: A round

    func round(peer: String, _ s: WireState) async -> WireState? {
        await preparation?.value
        guard peers.contains(where: { $0.id == peer }) else { return nil }
        merge(s)
        await adoptFeeds(s.feeds)
        await adoptSignIns(s.signIns)
        await applyReminders(s)
        guard peers.contains(where: { $0.id == peer }) else { return nil } // removed meanwhile
        var reply = localState()
        if let d = fingerprint() { server.remember(d, for: peer) }
        let asked = Set((s.newReminders?.items ?? []).map(\.id))
        reply.added = saved.added.filter { asked.contains($0.key) }
        saved.lastSync = Date().epochMs
        lastSync = Date()
        return reply
    }

    func merge(_ s: WireState) {
        for (id, at) in s.deleted where at > saved.deleted[id] ?? 0 { saved.deleted[id] = at }
        var mine = Dictionary(((try? context.fetch(FetchDescriptor<TaskItem>())) ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var changed = false
        for w in s.tasks.items {
            guard let id = UUID(uuidString: w.id), !w.title.isEmpty else { continue }
            if let t = mine[id] {
                let seconds = max(t.totalFocusSeconds, Int(wire: w.totalFocusSeconds))
                if w.updatedAt > t.updatedAt.epochMs { t.take(w); changed = true }
                if t.totalFocusSeconds != seconds { t.totalFocusSeconds = seconds; changed = true }
            } else if !(saved.deleted[w.id] ?? 0 >= w.updatedAt) {
                let t = TaskItem(id: id, title: w.title)
                t.take(w)
                t.totalFocusSeconds = Int(wire: w.totalFocusSeconds)
                context.insert(t)
                mine[id] = t
                changed = true
            }
        }
        for t in mine.values where saved.deleted[t.id.uuidString.lowercased()] ?? 0 >= t.updatedAt.epochMs {
            FedTask.keep(t, in: context)
            context.delete(t)
            changed = true
        }
        let fed = Dictionary(((try? context.fetch(FetchDescriptor<FedTask>())) ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        for (key, at) in s.fed ?? [:] {
            guard let id = UUID(uuidString: key), at > fed[id]?.completedAt.epochMs ?? -.infinity else { continue }
            if let f = fed[id] { f.completedAt = Date(epochMs: at) } else { context.insert(FedTask(id: id, completedAt: Date(epochMs: at))) }
            changed = true
        }

        let notes = Dictionary(((try? context.fetch(FetchDescriptor<DailyNote>())) ?? []).map { ($0.dayKey, $0) }, uniquingKeysWith: { a, _ in a })
        for w in s.notes.items {
            let content = notes[w.dayKey].map { SyncMerge.text(mac: $0.content, pc: w.content, base: w.base) } ?? w.content
            guard content != notes[w.dayKey]?.content else { continue }
            let note = notes[w.dayKey] ?? DailyNote(dayKey: w.dayKey)
            if notes[w.dayKey] == nil { context.insert(note) }
            note.content = content
            note.updatedAt = Date(epochMs: w.updatedAt)
            if w.dayKey == notepad.dayKey { notepad.adopt(content) }
        }

        var have = Set(((try? context.fetch(FetchDescriptor<FocusSessionRecord>())) ?? []).map(\.id))
        for w in s.sessions.items {
            guard let id = UUID(uuidString: w.id), !have.contains(id), let status = FocusSessionStatus(rawValue: w.status), status == .completed || status == .interrupted,
                  let type = FocusSessionType(rawValue: w.sessionType) else { continue }
            have.insert(id)
            let r = FocusSessionRecord(taskID: w.taskID.flatMap(UUID.init(uuidString:)), plannedDurationSeconds: Int(wire: w.plannedDurationSeconds), sessionType: type)
            r.id = id
            r.startedAt = Date(epochMs: w.startedAt)
            r.endedAt = Date(epochMs: w.endedAt ?? w.startedAt)
            r.actualFocusSeconds = Int(wire: w.actualFocusSeconds)
            r.status = status
            r.runningSince = nil
            context.insert(r)
        }
        try? context.save()
        if changed { tasks.refresh() }
    }

    private func adoptFeeds(_ theirs: [String: WireFeed]) async {
        var refresh = false
        for slot in ICSSlot.allCases {
            let mine = feed(slot), win = SyncMerge.feed(mine: mine, theirs: theirs[slot.rawValue])
            guard win != mine else { continue }
            let url = win.url.flatMap { ICalendarFeedProvider.normalize($0)?.absoluteString }
            if win.url != nil, url == nil { continue }
            if url != mine.url {
                guard calendar.ics.adopt(url, slot: slot) else { continue }
                refresh = true
            }
            saved.feedStamps[slot.rawValue] = win.at
        }
        if refresh { Task { await calendar.refreshIfAuthorized() } }
    }

    private func adoptSignIns(_ theirs: [String: WireSignIn]) async {
        let before = SharedSignIns.shared.all
        let (added, removed) = await usage.adoptSignIns(theirs)
        saved.autoMeters = saved.autoMeters.filter { !removed.contains($0) } + added
        let now = SharedSignIns.shared.all
        guard now != before, let d = try? JSONEncoder().encode(now) else { return }
        if now.isEmpty { try? keychain.delete(account: Self.signInsAccount) } else { try? keychain.set(String(decoding: d, as: UTF8.self), account: Self.signInsAccount) }
    }

    /// Writes the PC's ticks and new reminders into Apple Reminders.
    private func applyReminders(_ s: WireState) async {
        let r = calendar.reminders
        guard preferences.isOn(.reminders), r.status == "connected" else { return }
        var changed = r.setDone(s.doneReminders ?? [:])
        for n in s.newReminders?.items ?? [] where saved.added[n.id] == nil {
            guard let id = r.create(title: n.title, due: n.dueAt.map(Date.init(epochMs:)), listIDs: preferences.enabledReminderListIDs) else { continue }
            saved.added[n.id] = id // before anything can suspend: a second request must find it
            changed = true
        }
        if changed { await r.reload(listIDs: preferences.enabledReminderListIDs) }
    }
}

private extension WireTask {
    init(_ t: TaskItem) {
        self.init(id: t.id.uuidString.lowercased(), title: t.title, notes: t.notes, urlString: t.urlString, createdAt: t.createdAt.epochMs, updatedAt: t.updatedAt.epochMs,
                  completedAt: t.completedAt?.epochMs, dueAt: t.dueAt?.epochMs, isCompleted: t.isCompleted, sortOrder: Double(t.sortOrder), totalFocusSeconds: Double(t.totalFocusSeconds))
    }
}

private extension WireSession {
    init(_ s: FocusSessionRecord) {
        self.init(id: s.id.uuidString.lowercased(), taskID: s.taskID?.uuidString.lowercased(), startedAt: s.startedAt.epochMs, endedAt: s.endedAt?.epochMs,
                  plannedDurationSeconds: Double(s.plannedDurationSeconds), actualFocusSeconds: Double(s.actualFocusSeconds), status: s.statusRaw, sessionType: s.sessionTypeRaw)
    }
}

private extension TaskItem {
    /// Everything but the focus time (it only grows) and what belongs to this Mac.
    @MainActor func take(_ w: WireTask) {
        title = w.title
        notes = w.notes
        urlString = w.urlString.flatMap { TaskService.isValidHTTPURL($0) ? $0 : nil }
        createdAt = Date(epochMs: w.createdAt)
        updatedAt = Date(epochMs: w.updatedAt)
        completedAt = w.completedAt.map(Date.init(epochMs:))
        dueAt = w.dueAt.map(Date.init(epochMs:))
        isCompleted = w.isCompleted
        if w.isCompleted { isActiveFocus = false }
        sortOrder = Int(wire: w.sortOrder)
    }
}
