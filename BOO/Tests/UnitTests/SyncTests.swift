import CryptoKit
import SwiftData
import SwiftUI
import XCTest
@testable import BOO

@MainActor
final class SyncTests: XCTestCase {
    private struct Vector: Decodable {
        struct Code: Decodable { let address: [UInt8]; let secret: Data; let text: String }
        struct Text: Decodable { let mac: String, pc: String, out: String; let base: String? }
        let macPrivate: Data, pcPrivate: Data, shared: Data
        let pcHello: String, macHello: String
        let pcToMac: [Data], macToPC: [Data]
        let code: Code
        let text: [Text]
    }

    /// The same file the Windows tests use: both apps must produce exactly these bytes.
    private func vector() throws -> Vector {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        return try JSONDecoder().decode(Vector.self, from: Data(contentsOf: root.appendingPathComponent("windows/test/sync-vector.json")))
    }

    func testChannelMatchesWindows() throws {
        let v = try vector()
        let mac = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: v.macPrivate), pc = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: v.pcPrivate)
        let keys = try syncSessionKeys(mine: mac, theirs: pc.publicKey.rawRepresentation, shared: v.shared, pcHello: Data(v.pcHello.utf8), macHello: Data(v.macHello.utf8))
        var incoming = SyncSealer(key: keys.pcToMac), outgoing = SyncSealer(key: keys.macToPC)
        XCTAssertEqual(String(decoding: try incoming.open(v.pcToMac[0]), as: UTF8.self), "hello mac")
        XCTAssertThrowsError(try incoming.open(v.pcToMac[0]), "a repeated frame must not open")
        XCTAssertEqual(try outgoing.seal(Data("hello pc".utf8)), v.macToPC[0])
    }

    func testCodeAndNoteRulesMatchWindows() throws {
        let v = try vector()
        XCTAssertEqual(PairingCode(address: v.code.address, secret: v.code.secret).text, v.code.text)
        for t in v.text { XCTAssertEqual(SyncMerge.text(mac: t.mac, pc: t.pc, base: t.base), t.out, "\(t)") }
    }

    func testFeedRules() {
        let none = WireFeed(url: nil, at: 0), link = WireFeed(url: "https://a", at: 0), other = WireFeed(url: "https://b", at: 0)
        XCTAssertEqual(SyncMerge.feed(mine: none, theirs: link), link)
        XCTAssertEqual(SyncMerge.feed(mine: link, theirs: other), link, "links from before pairing are never replaced")
        XCTAssertEqual(SyncMerge.feed(mine: link, theirs: WireFeed(url: nil, at: 5)), WireFeed(url: nil, at: 5))
    }

    // MARK: Merging into the store

    private struct Rig {
        let context: ModelContext, tasks: TaskService, notepad: NotepadService, sync: SyncService, keychain: KeychainStore
    }

    /// In-memory data, a throwaway defaults suite and Keychain service: never the user's own.
    private func rig(port: UInt16 = 0) throws -> Rig {
        let persistence = PersistenceController(inMemory: true)
        let keychain = KeychainStore(service: "app.boo.companion.tests.\(UUID().uuidString)")
        let preferences = AppPreferences()
        let suite = "app.boo.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let tasks = TaskService(modelContext: persistence.mainContext), notepad = NotepadService(modelContext: persistence.mainContext)
        notepad.ensureToday()
        let sync = SyncService(context: persistence.mainContext, tasks: tasks, notepad: notepad,
                               calendar: CalendarSyncService(keychain: keychain, preferences: preferences), usage: UsageAggregator(preferences: preferences),
                               preferences: preferences, keychain: keychain, defaults: defaults, port: port)
        addTeardownBlock { @MainActor in
            sync.removeAll()
            defaults.removePersistentDomain(forName: suite)
        }
        self.persistence.append(persistence)
        return Rig(context: persistence.mainContext, tasks: tasks, notepad: notepad, sync: sync, keychain: keychain)
    }

    /// macOS announces midnight on a background thread, where main-actor code stops the app.
    func testMidnightOnAnotherThreadDoesNotCrash() async throws {
        let r = try rig()
        await Task.detached { NotificationCenter.default.post(name: .NSCalendarDayChanged, object: nil) }.value
        withExtendedLifetime(r.sync) {}
    }
    private var persistence: [PersistenceController] = []

    private func state(tasks: [WireTask] = [], deleted: [String: Double] = [:], notes: [WireNote] = [], sessions: [WireSession] = []) -> WireState {
        WireState(tasks: Lossy(tasks), deleted: deleted, notes: Lossy(notes), sessions: Lossy(sessions), feeds: [:], signIns: [:])
    }

    private func wire(_ id: UUID, _ title: String, updated: Date, done: Bool = false, seconds: Double = 0) -> WireTask {
        WireTask(id: id.uuidString.lowercased(), title: title, createdAt: 1000, updatedAt: updated.epochMs, completedAt: done ? updated.epochMs : nil,
                 isCompleted: done, sortOrder: 0, totalFocusSeconds: seconds)
    }

    func testTasksMerge() throws {
        let r = try rig()
        r.tasks.addTask(title: "Mine", urlString: "https://example.com")
        let mine = try XCTUnwrap(r.tasks.tasks.first), later = Date().addingTimeInterval(60)
        r.sync.merge(state(tasks: [wire(mine.id, "Older edit", updated: .distantPast, seconds: 90), wire(UUID(), "From PC", updated: later)]))
        XCTAssertEqual(Set(r.tasks.tasks.map(\.title)), ["Mine", "From PC"])
        XCTAssertEqual(mine.totalFocusSeconds, 90, "focus time is kept even when the older title loses")
        r.sync.merge(state(tasks: [wire(mine.id, "Newer edit", updated: later, done: true)]))
        XCTAssertEqual(mine.title, "Newer edit")
        XCTAssertTrue(mine.isCompleted)
        XCTAssertNil(mine.urlString, "a link removed on the PC is removed here")
        r.sync.merge(state(deleted: [mine.id.uuidString.lowercased(): later.epochMs + 1]))
        XCTAssertEqual(r.tasks.tasks.map(\.title), ["From PC"])
        r.sync.merge(state(tasks: [wire(UUID(uuidString: r.sync.localState().deleted.keys.first!)!, "Back?", updated: later)]))
        XCTAssertEqual(r.tasks.tasks.map(\.title), ["From PC"], "a deleted task stays deleted")
    }

    func testDeletedTasksStayFed() throws {
        let r = try rig()
        let fed = { try r.context.fetch(FetchDescriptor<FedTask>()).map { $0.completedAt.epochMs }.sorted() }
        r.tasks.addTask(title: "Done")
        let done = try XCTUnwrap(r.tasks.tasks.first), key = done.id.uuidString.lowercased()
        r.tasks.complete(done)
        let at = try XCTUnwrap(done.completedAt).epochMs
        // Deleted on a PC before 1.0.5, which doesn't say that it was completed.
        r.sync.merge(state(deleted: [key: Date().addingTimeInterval(60).epochMs]))
        XCTAssertTrue(r.tasks.tasks.isEmpty)
        XCTAssertEqual(try fed().map { $0.rounded() }, [at])
        // Completed and deleted on the PC before this Mac ever saw it; the same news twice counts once.
        var s = state()
        s.fed = [UUID().uuidString.lowercased(): 5000, key: at, "not an id": 1]
        r.sync.merge(s)
        r.sync.merge(s)
        XCTAssertEqual(try fed(), [5000, at])
        XCTAssertEqual(r.sync.localState().fed?.count, 2, "sent back to every PC")
    }

    func testNotesAndSessionsMerge() throws {
        let r = try rig(), today = r.notepad.dayKey
        r.notepad.save("on the mac")
        let revision = r.notepad.revision
        let s = WireSession(id: UUID().uuidString.lowercased(), startedAt: 1000, endedAt: 2000, plannedDurationSeconds: 1500, actualFocusSeconds: 1e300, status: "completed", sessionType: "focus")
        r.sync.merge(state(notes: [WireNote(dayKey: today, content: "on the pc", updatedAt: 5), WireNote(dayKey: "2026-01-01", content: "old", updatedAt: 5)], sessions: [s, s]))
        XCTAssertEqual(r.notepad.todayContent, "on the mac\n\non the pc")
        XCTAssertEqual(r.notepad.revision, revision + 1, "an open editor reloads")
        XCTAssertEqual(try r.context.fetch(FetchDescriptor<DailyNote>()).count, 2)
        r.sync.merge(state(sessions: [s]))
        XCTAssertEqual(try r.context.fetch(FetchDescriptor<FocusSessionRecord>()).count, 1)
    }

    /// The PC lists the reminders the Mac's own card does.
    func testRemindersTodayOnly() {
        func row(_ id: String, _ days: Double?) -> ReminderRow { ReminderRow(id: id, listID: "l", title: id, isCompleted: false, created: Date(), due: days.map { Date().addingTimeInterval($0 * 86_400) }) }
        let rows = [row("overdue", -3), row("today", 0), row("next week", 7), row("undated", nil)]
        let p = AppPreferences(), was = p.remindersTodayOnly
        defer { p.remindersTodayOnly = was }
        p.remindersTodayOnly = true
        XCTAssertEqual(p.listed(rows).map(\.id), ["overdue", "today"])
        p.remindersTodayOnly = false
        XCTAssertEqual(p.listed(rows).count, 4)
    }

    func testOneBadRecordDoesNotStopTheRest() throws {
        let json = #"{"tasks":[{"id":1},{"id":"a","title":"ok","createdAt":1,"updatedAt":1.5,"isCompleted":false,"sortOrder":0,"totalFocusSeconds":0}],"deleted":{},"notes":[],"sessions":[],"feeds":{},"signIns":{}}"#
        XCTAssertEqual(try JSONDecoder().decode(WireState.self, from: Data(json.utf8)).tasks.items.map(\.title), ["ok"])
    }

    /// With BOO_TEST_PNG_DIR set, writes pictures of the Sync page for a visual check.
    func testSyncPageSnapshots() throws {
        guard let dir = ProcessInfo.processInfo.environment["BOO_TEST_PNG_DIR"] else { throw XCTSkip("no output folder") }
        let r = try rig(port: 47_917)
        func snap(_ name: String) throws {
            let host = NSHostingView(rootView: SyncSettingsView().environmentObject(r.sync).padding(22).background(Color(nsColor: .windowBackgroundColor)))
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 640, height: 720), styleMask: [.titled], backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.6))
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/\(name).png"))
        }
        try snap("sync_off")
        r.sync.startPairing()
        try snap("sync_code")
    }

    /// The real listener against the real Windows client. Run together with windows/test/sync-interop.test.ts:
    /// TEST_RUNNER_BOO_INTEROP=<dir> for this one, BOO_INTEROP=<dir> for the other, with the same empty folder.
    func testAgainstTheWindowsClient() async throws {
        guard let dir = ProcessInfo.processInfo.environment["BOO_INTEROP"] else { throw XCTSkip("needs the Windows client") }
        func eventually(_ what: String, _ ok: () -> Bool) async throws {
            for _ in 0..<300 { if ok() { return }; try await Task.sleep(for: .milliseconds(100)) }
            XCTFail("never happened: \(what)")
        }
        let r = try rig(port: 47_916)
        r.tasks.addTask(title: "From the Mac 🖥️", urlString: "https://example.com")
        r.notepad.save("mac note")
        r.sync.startPairing()
        let code = try XCTUnwrap(r.sync.pairing?.code.text)
        try code.write(toFile: dir + "/code.txt", atomically: true, encoding: .utf8)
        try await eventually("the PC's task arrives") { r.tasks.tasks.contains { $0.title == "From the PC" } }
        XCTAssertNil(r.sync.pairing, "a code works once")
        XCTAssertEqual(r.sync.connected.count, 1)
        XCTAssertEqual(r.notepad.todayContent, "mac note\n\npc note")
        XCTAssertEqual(r.sync.localState().feeds["other"]?.url, "https://127.0.0.1:1/pc.ics", "calendar links are taken over")
        r.tasks.addTask(title: "Later on the Mac", urlString: nil)
        try await eventually("the PC deletes its task") { !r.tasks.tasks.contains { $0.title == "From the PC" } }
        XCTAssertEqual(r.sync.localState().fed.map { Array($0.values) }, [5000], "it still counts as fed here")
        XCTAssertEqual(r.tasks.tasks.count, 2)
        try await eventually("the PC unpairs") { r.sync.peers.isEmpty }
        XCTAssertEqual(r.tasks.tasks.count, 2, "unpairing keeps the data")
    }
}
