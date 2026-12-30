import XCTest
import SwiftUI
import Carbon
@testable import BOO

@MainActor
final class UsageAndCalendarTests: XCTestCase {
    func testCalendarDedup() {
        let a = CalendarEventDTO(
            dedupeKey: "a", eventID: "1", calendarID: "c", source: "eventkit",
            title: "Sync", startAt: Date(timeIntervalSince1970: 1000),
            endAt: Date(timeIntervalSince1970: 1900), isAllDay: false, meetingURL: nil, location: nil
        )
        let b = CalendarEventDTO(
            dedupeKey: "b", eventID: "2", calendarID: "g", source: "google-oauth",
            title: "Sync", startAt: Date(timeIntervalSince1970: 1000),
            endAt: Date(timeIntervalSince1970: 1900), isAllDay: false, meetingURL: nil, location: nil
        )
        let result = CalendarSyncService.deduplicate([a, b])
        XCTAssertEqual(result.count, 1)
    }

    func testShortTitles() {
        func short(_ t: String) -> String {
            CalendarEventDTO(dedupeKey: "a", eventID: "a", calendarID: "c", source: "ics", title: t, startAt: Date(), endAt: Date(), isAllDay: false, meetingURL: nil, location: nil).shortTitle
        }
        XCTAssertEqual(short("30 min meeting between Ada Lovelace and Alan Turing"), "30 min meeting")
        XCTAssertEqual(short("15 Minute Meeting between Ada and Alan"), "15 Minute Meeting")
        XCTAssertEqual(short("Difference between A and B"), "Difference between A and B")
        XCTAssertEqual(short("Meeting with Ada"), "Meeting with Ada")
    }

    func testBuddyPassMeetingsIncrementOnce() throws {
        let persistence = PersistenceController(inMemory: true)
        let companion = CompanionStore(modelContext: persistence.mainContext)
        companion.ensureProfile()
        let buddy = BuddyPassService(modelContext: persistence.mainContext, companionStore: companion)
        buddy.recordMeetingSurvived(eventKey: "meet-1")
        buddy.recordMeetingSurvived(eventKey: "meet-1")
        XCTAssertEqual(buddy.snapshot().meetingsSurvived, 1)
    }

    func testTaskURLValidation() {
        XCTAssertTrue(TaskService.isValidHTTPURL("https://ok.com"))
        XCTAssertFalse(TaskService.isValidHTTPURL("file:///tmp/x"))
        XCTAssertFalse(TaskService.isValidHTTPURL("not a url"))
    }

    func testICSParsesFoldedTZAndWeeklyRecurrence() {
        let ics = """
        BEGIN:VCALENDAR
        BEGIN:VEVENT
        UID:a1
        SUMMARY:Standup\\, daily
        DTSTART;TZID=America/New_York:20260105T090000
        DTEND;TZID=America/New_York:20260105T093000
        RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4
        END:VEVENT
        BEGIN:VEVENT
        UID:b1
        SUMMARY:Holiday
        DTSTART;VALUE=DATE:20260110
        END:VEVENT
        END:VCALENDAR
        """.replacingOccurrences(of: "\n        ", with: "\n")
        let from = Date(timeIntervalSince1970: 1_767_000_000) // 2025-12-29
        let evs = ICalParser.parse(text: ics, rangeStart: from, rangeEnd: from.addingTimeInterval(60 * 86400))
        XCTAssertEqual(evs.filter { $0.eventID == "a1" }.count, 4)
        XCTAssertEqual(evs.first { $0.eventID == "a1" }?.title, "Standup, daily")
        XCTAssertTrue(evs.first { $0.eventID == "b1" }?.isAllDay ?? false)
    }

    func testWebcalNormalizes() {
        XCTAssertEqual(ICalendarFeedProvider.normalize("webcal://x.com/a.ics")?.absoluteString, "https://x.com/a.ics")
        XCTAssertNil(ICalendarFeedProvider.normalize("file:///etc/passwd"))
    }

    func testAchievementCardRendersAtFullResolution() throws {
        let snap = BuddyPassService.Snapshot(buddyNumber: "N° 0042", name: "BOO", status: "FED", adopted: Date(), daysTogether: 3,
                                             tasksFed: 12, focusedSeconds: 5400, firstMealTitle: nil, snackTitle: nil, meetingsSurvived: 2)
        let r = ImageRenderer(content: AchievementCardView(snap: snap, look: .original(.mint), outfit: .crown))
        r.scale = 3
        let cg = try XCTUnwrap(r.cgImage)
        XCTAssertEqual(cg.width, 1920)
        XCTAssertEqual(cg.height, 1200)
        if let dir = ProcessInfo.processInfo.environment["BOO_TEST_PNG_DIR"] {
            try NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/card.png"))
            for px in [16, 32, 128, 256, 512, 1024] { // app icon = the notch companion, on the macOS icon grid
                let i = ImageRenderer(content: CompanionFace(look: .boo, size: CGFloat(px) * 0.8, blinks: false).frame(width: CGFloat(px), height: CGFloat(px)))
                i.scale = 1
                if let c = i.cgImage { try NSBitmapImageRep(cgImage: c).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/icon_\(px).png")) }
            }
            let g = ImageRenderer(content: HStack(spacing: 12) { ForEach(BooColor.allCases) { l in CompanionFace(look: .original(l), size: 60, outfit: .none, blinks: false) } }
                .padding(20).background(Color.gray.opacity(0.3)))
            g.scale = 2
            if let c = g.cgImage { try NSBitmapImageRep(cgImage: c).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/looks.png")) }
        }
    }

    func testOnlyMovingTowardTheNotchCountsAsADragToIt() {
        let pill = NSRect(x: 600, y: 868, width: 240, height: 32)
        func nears(_ a: (CGFloat, CGFloat), _ b: (CGFloat, CGFloat)) -> Bool {
            NotchWindowController.isNearing(pill, from: NSPoint(x: a.0, y: a.1), to: NSPoint(x: b.0, y: b.1))
        }
        XCTAssertFalse(nears((700, 830), (702, 833)), "a click on a tab under the notch that slips a little")
        XCTAssertFalse(nears((700, 830), (560, 830)), "dragging sideways past the notch")
        XCTAssertFalse(nears((700, 850), (700, 600)), "dragging away")
        XCTAssertTrue(nears((700, 300), (700, 820)), "up from the desktop")
        XCTAssertTrue(nears((200, 850), (560, 850)), "in from the side")
    }

    func testPixelCompanionsLoadSearchAndRoundTrip() throws {
        XCTAssertEqual(PixelArt.companions.count, 442)
        for c in PixelArt.companions {
            for step in (c.idle ?? []) + (c.hover ?? []) + [[c.tile, 1]] {
                XCTAssertNotNil(PixelArt.tile(step[0]), c.id)
                XCTAssertGreaterThan(step[1], 0, c.id)
            }
        }
        for look in CompanionLook.allCases { XCTAssertEqual(CompanionLook(rawValue: look.rawValue), look) }
        XCTAssertEqual(CompanionLook(rawValue: "ghost"), .original(.ghost), "saved choices from before the pixel set keep their look")
        XCTAssertNil(CompanionLook(rawValue: "pixel:nope"))
        for o in HolidayOutfit.allCases where o != .none { XCTAssertNotNil(PixelArt.outfit(o), o.rawValue) }

        func found(_ q: String) -> [String] { CompanionLook.allCases.filter { $0.matches(q) }.map(\.rawValue) }
        XCTAssertEqual(found("").count, 453)
        XCTAssertTrue(found("KITTEN").contains("pixel:cat"), "tags are searched")
        XCTAssertTrue(found("spooky ghost").contains("pixel:ghost"), "words match in any order")
        XCTAssertTrue(found("boo").contains("mint"), "the originals are searchable too")
        XCTAssertTrue(found("zzzz").isEmpty)

        let steps = [[7, 100], [8, 50]], start = Date(timeIntervalSinceReferenceDate: 800_000_000)
        let entries = StepSchedule(steps: steps).entries(from: start, mode: .normal)
        let shown = (0..<9).compactMap { _ in entries.next() }.dropFirst().map { StepSchedule.tile(steps, at: $0) }
        XCTAssertTrue(zip(shown, shown.dropFirst()).allSatisfy { $0 != $1 }, "every redraw shows the next drawing: \(shown)")
    }

    /// With BOO_TEST_PNG_DIR set, writes pictures of the picker for a visual check.
    func testCompanionPickerSnapshots() throws {
        guard let dir = ProcessInfo.processInfo.environment["BOO_TEST_PNG_DIR"] else { throw XCTSkip("no output folder") }
        let persistence = PersistenceController(inMemory: true)
        let store = CompanionStore(modelContext: persistence.mainContext)
        store.ensureProfile()
        func snap(_ name: String, _ view: some View, _ size: NSSize) throws {
            let host = NSHostingView(rootView: view.environmentObject(store).environmentObject(AppPreferences()))
            let window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled], backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.6))
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/\(name).png"))
        }
        let back = Color(nsColor: .windowBackgroundColor)
        for (id, outfit) in [("default", HolidayOutfit.crown), ("pixel:cat", .halloween), ("pixel:whale", .shades)] {
            store.setAppearance(id); store.setOutfit(outfit)
            try snap("picker_" + id.replacingOccurrences(of: ":", with: "_"), CompanionSettingsView().padding(22).background(back), NSSize(width: 680, height: 620))
        }
        try snap("picker_small", CompanionSettingsView().padding(14).background(back), NSSize(width: 403, height: 420))
        let sample = ["cat", "ghost", "dog", "duck", "robot", "heart", "whale", "pizza", "rocket", "astronaut", "happy", "bell"].compactMap { CompanionLook(rawValue: "pixel:" + $0) }
        let outfits = ImageRenderer(content: VStack(spacing: 34) {
            ForEach(HolidayOutfit.allCases, id: \.self) { o in HStack(spacing: 16) { ForEach(sample) { CompanionFace(look: $0, size: 48, outfit: o, blinks: false) } } }
        }.padding(40).background(.black))
        outfits.scale = 2
        try NSBitmapImageRep(cgImage: XCTUnwrap(outfits.cgImage)).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir + "/outfits.png"))
        for (i, look) in sample.prefix(4).enumerated() {
            try BOOIcon.image(size: 18, look: look).tiffRepresentation?.write(to: URL(fileURLWithPath: dir + "/menubar_\(i).tiff"))
        }
    }

    @MainActor func testClaudeRateLimitsParseAndExpire() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        let json = #"{"rate_limits":{"five_hour":{"used_percentage":42.5,"resets_at":1003600},"seven_day":{"used_percentage":10,"resets_at":999000}}}"#
        let snap = ClaudeUsageProvider.snapshot(from: Data(json.utf8), capturedAt: now, now: now)
        XCTAssertEqual(snap.windows.count, 1, "the already-reset weekly window must be dropped, not shown as 0%")
        XCTAssertEqual(snap.windows[0].name, "5-hour session")
        XCTAssertEqual(snap.windows[0].usedPercent, 42.5)
        XCTAssertEqual(snap.windows[0].resetLabel(now: now), "resets in 1h 0m")
        let none = ClaudeUsageProvider.snapshot(from: Data(#"{"rate_limits":null}"#.utf8), capturedAt: now, now: now)
        XCTAssertTrue(none.windows.isEmpty)
        XCTAssertEqual(none.freshness, .unavailable)
    }

    @MainActor func testCodexRolloutParsesWeeklyOnlyAndExpiredWindows() {
        let now = Date(timeIntervalSince1970: 2_000_000)
        let weeklyOnly = """
        {"timestamp":"2033-05-18T03:33:19.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"primary":{"used_percent":37.0,"window_minutes":10080,"resets_at":2100000},"secondary":null,"plan_type":"free"}}}
        """
        let a = CodexUsageProvider.snapshot(fromTail: "garbage\n" + weeklyOnly, fileDate: now, now: now)
        XCTAssertEqual(a?.windows.map(\.name), ["Weekly"])
        XCTAssertEqual(a?.windows.first?.usedPercent, 37)
        let expired = weeklyOnly.replacingOccurrences(of: "2100000", with: "1999000")
        let b = CodexUsageProvider.snapshot(fromTail: expired, fileDate: now, now: now)
        XCTAssertNil(b?.windows.first?.usedPercent, "a rolled-over window is unknown, never 0%")
        XCTAssertNil(CodexUsageProvider.snapshot(fromTail: #"{"payload":{"type":"token_count","rate_limits":null}}"#, fileDate: now, now: now))
    }

    func testSoundCopiesPlayConcurrently() throws {
        guard let base = NSSound(named: "Pop"), NSSound(named: "Pop") === base || true else { throw XCTSkip("no system sound") }
        let a = try XCTUnwrap(base.copy() as? NSSound), b = try XCTUnwrap(base.copy() as? NSSound)
        a.volume = 0; b.volume = 0
        XCTAssertTrue(a.play())
        XCTAssertTrue(b.play(), "an independent copy must start even while another completion sound is playing")
    }

    func testCodexAPIParsesWindowsByRealLength() {
        let now = Date()
        let obj: [String: Any] = ["plan_type": "plus", "rate_limit": [
            "primary_window": ["used_percent": 40, "limit_window_seconds": 18_000, "reset_after_seconds": 600],
            "secondary_window": ["used_percent": 10, "limit_window_seconds": 604_800, "reset_at": now.timeIntervalSince1970 + 3600]]]
        let snap = CodexUsageProvider.snapshot(fromAPI: obj, now: now)
        XCTAssertEqual(snap?.windows.map(\.name), ["5-hour session", "Weekly"])
        XCTAssertEqual(snap?.planLabel, "Plus")
        XCTAssertNil(CodexUsageProvider.snapshot(fromAPI: ["rate_limit": [:]], now: now))
    }

    func testCursorSummaryParsesPlanPercentages() {
        let obj: [String: Any] = ["membershipType": "pro_student", "billingCycleEnd": "2099-01-01T00:00:00.000Z",
                                  "individualUsage": ["plan": ["totalPercentUsed": 100, "autoPercentUsed": 40, "apiPercentUsed": 100]]]
        let snap = CursorUsageProvider.snapshot(from: obj, now: Date())
        XCTAssertEqual(snap?.windows.map(\.name), ["Total", "Auto", "API"])
        XCTAssertEqual(snap?.planLabel, "Pro Student")
        XCTAssertNotNil(snap?.windows.first?.resetsAt)
        XCTAssertNil(CursorUsageProvider.snapshot(from: [:], now: Date()))
    }

    /// A quit Cursor leaves a database in write-ahead mode without its log, which plain read-only access can't open.
    func testCursorSignInIsReadWhileCursorIsClosed() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("boo cursor #\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let db = dir.appendingPathComponent("state.vscdb").path
        XCTAssertNil(CursorUsageProvider.storedValue(in: db))
        let made = CLITools.run("/usr/bin/sqlite3", [db, "pragma journal_mode=wal; create table ItemTable(key text, value blob); insert into ItemTable values('cursorAuth/accessToken','tok'); pragma wal_checkpoint(truncate);"])
        XCTAssertEqual(made?.status, 0)
        for end in ["-wal", "-shm"] { try? FileManager.default.removeItem(atPath: db + end) }
        XCTAssertEqual(CursorUsageProvider.storedValue(in: db), "tok")
    }

    func testClaudeSignedOutLeftoverIsNotALogin() {
        func login(_ s: String) -> Bool { ClaudeUsageProvider.holdsLogin(Data(s.utf8)) }
        XCTAssertTrue(login(#"{"claudeAiOauth":{"accessToken":"t","expiresAt":1}}"#), "an expired login is renewed, not signed out")
        XCTAssertFalse(login(#"{"mcpOAuth":{},"claudeAiOauth":{"accessToken":"","refreshToken":"","expiresAt":0}}"#))
        XCTAssertFalse(login(#"{"mcpOAuth":{"x":{"accessToken":"t"}}}"#))
        XCTAssertFalse(login("nope"))
    }

    func testLyricsParsing() {
        let lrc = "[ar:Someone]\n[00:12.50]First line\n[00:20.00][01:05.25]Chorus\n[01:30.00]"
        let lines = NowPlayingService.parseLRC(lrc)
        XCTAssertEqual(lines.map(\.text), ["First line", "Chorus", "Chorus", ""])
        XCTAssertEqual(lines[2].time, 65.25, accuracy: 0.001)
        XCTAssertEqual(NowPlayingService.parseLyrics(["plainLyrics": "hello"]), .plain("hello"))
        XCTAssertEqual(NowPlayingService.parseLyrics(["instrumental": true]), .unavailable)
        // Timed fallback: only a recording within 2 s of the song's length counts.
        let results: [[String: Any]] = [["duration": 196, "syncedLyrics": "[00:10.24]far"], ["duration": 193.5, "plainLyrics": "x"],
                                        ["duration": 191, "syncedLyrics": "[00:09.00]near"]]
        XCTAssertEqual(NowPlayingService.timedMatch(in: results, duration: 192)?.first?.text, "near")
        XCTAssertNil(NowPlayingService.timedMatch(in: Array(results.prefix(2)), duration: 192))
    }

    func testFeatureTogglesAndPresets() {
        let prefs = AppPreferences()
        let saved = prefs.disabledFeatures
        defer { prefs.disabledFeatures = saved }
        prefs.applyPreset(Set(Feature.allCases))
        XCTAssertTrue(Feature.allCases.allSatisfy { prefs.isOn($0) })
        prefs.setFeature(.calendar, on: false)
        XCTAssertFalse(prefs.isOn(.calendar))
        XCTAssertTrue(prefs.isOn(.tasks))
        prefs.applyPreset(Feature.minimal)
        XCTAssertTrue(Feature.allCases.allSatisfy { !prefs.isOn($0) })
        XCTAssertEqual(AppPreferences().disabledFeatures.count, Feature.allCases.count) // persisted
    }
}

final class HotkeyModifierTests: XCTestCase {
    func testCarbonModifiers() {
        XCTAssertEqual(HotkeyManager.carbonModifiers(NSEvent.ModifierFlags([.command, .shift]).rawValue), UInt32(cmdKey | shiftKey))
        XCTAssertEqual(HotkeyManager.carbonModifiers(NSEvent.ModifierFlags([.control, .option]).rawValue), UInt32(controlKey | optionKey))
        XCTAssertEqual(HotkeyManager.carbonModifiers(0), UInt32(controlKey | optionKey)) // nothing stored → default ⌃⌥
    }
}
