import Foundation
import Combine
import EventKit
import AppKit

@MainActor
final class CalendarSyncService: ObservableObject {
    private let keychain: KeychainStore
    private let preferences: AppPreferences
    let apple: AppleCalendarProvider
    let ics: ICalendarFeedProvider
    let reminders: RemindersProvider

    @Published private(set) var events: [CalendarEventDTO] = []
    @Published private(set) var lastRefresh: Date?
    @Published private(set) var isRefreshing = false
    @Published var statusMessage: String = "Calendars optional"
    /// Per-feed outcome so Settings can say exactly which link failed and why.
    @Published private(set) var feedErrors: [ICSSlot: String] = [:]
    @Published private(set) var feedCounts: [ICSSlot: Int] = [:]
    @Published private(set) var feedSlots: [ICSSlot] = []
    /// A link was added or removed here, for sync with a paired PC.
    var onFeedChanged: (ICSSlot) -> Void = { _ in }
    private var refreshTimer: Timer?
    private var observers: [NSObjectProtocol] = []

    init(keychain: KeychainStore, preferences: AppPreferences) {
        self.keychain = keychain
        self.preferences = preferences
        self.apple = AppleCalendarProvider()
        self.ics = ICalendarFeedProvider(keychain: keychain)
        self.reminders = RemindersProvider()
        feedSlots = ics.configuredSlots
        // Keep the calendar live without a manual refresh.
        // Apple Calendar changes arrive instantly as EKEventStoreChanged below; this poll is for subscribed ICS feeds.
        let t = Timer(timeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.refreshIfAuthorized() }
        }
        t.tolerance = 10
        RunLoop.main.add(t, forMode: .common)
        refreshTimer = t
        // Changes made on another device (iPhone, Google, iCloud) land in the store as this notification.
        let nc = NotificationCenter.default
        let wake: [(NotificationCenter, Notification.Name)] = [
            (nc, .EKEventStoreChanged), (nc, NSApplication.didBecomeActiveNotification), (NSWorkspace.shared.notificationCenter, NSWorkspace.didWakeNotification)
        ]
        observers = wake.map { center, name in
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in await self?.refreshIfAuthorized() }
            }
        }
    }

    /// Window big enough for the month grid to page back/forward a little.
    private var range: (Date, Date) {
        let now = Date()
        return (now.addingTimeInterval(-40 * 86400), now.addingTimeInterval(120 * 86400))
    }

    func refreshIfAuthorized() async {
        guard preferences.isOn(.calendar), !isRefreshing else { return }
        isRefreshing = true
        defer { isRefreshing = false }
        let (from, to) = range
        var all: [CalendarEventDTO] = []

        appleConnected = await apple.connectionStatus() == "connected"
        if appleConnected,
           let ek = try? await apple.fetchEvents(from: from, to: to) {
            all.append(contentsOf: ek)
        }
        var errors: [ICSSlot: String] = [:]
        var counts: [ICSSlot: Int] = [:]
        for slot in ics.configuredSlots {
            do {
                let evs = try await ics.fetchEvents(slot: slot, from: from, to: to)
                counts[slot] = evs.count
                all.append(contentsOf: evs)
            } catch {
                errors[slot] = error.localizedDescription
            }
        }
        feedErrors = errors
        feedCounts = counts
        feedSlots = ics.configuredSlots

        let fresh = Self.deduplicate(all)
            .filter { preferences.enabledCalendarIDs.isEmpty || preferences.enabledCalendarIDs.contains($0.calendarID) }
            .sorted { $0.startAt < $1.startAt }
        if fresh != events { events = fresh } // unchanged events must not re-run every subscriber
        lastRefresh = Date()
        let upcoming = events.filter { $0.endAt > Date() }.count
        statusMessage = upcoming == 0 ? "No upcoming events" : "\(upcoming) upcoming"
    }

    var nextEvent: CalendarEventDTO? {
        let now = Date()
        return events.first { $0.endAt > now && !$0.isAllDay }
    }

    var hasAnySource: Bool {
        !feedSlots.isEmpty || appleConnected
    }
    @Published private(set) var appleConnected = false

    func events(on day: Date) -> [CalendarEventDTO] {
        let cal = Calendar.current
        let start = cal.startOfDay(for: day)
        let end = cal.date(byAdding: .day, value: 1, to: start) ?? start.addingTimeInterval(86400)
        return events.filter { $0.startAt < end && $0.endAt > start && !($0.isAllDay && $0.endAt <= start.addingTimeInterval(1)) }
    }

    static func deduplicate(_ events: [CalendarEventDTO]) -> [CalendarEventDTO] {
        var seen = Set<String>()
        var result: [CalendarEventDTO] = []
        for e in events {
            let fuzzy = "\(e.title.lowercased())|\(Int(e.startAt.timeIntervalSince1970))|\(Int(e.endAt.timeIntervalSince1970))"
            if seen.contains(e.dedupeKey) || seen.contains(fuzzy) { continue }
            seen.insert(e.dedupeKey)
            seen.insert(fuzzy)
            result.append(e)
        }
        return result
    }

    // MARK: Apple

    func connectApple() async {
        _ = await apple.requestAccess()
        appleConnected = await apple.connectionStatus() == "connected"
        await refreshIfAuthorized()
    }

    func refreshAppleState() async {
        appleConnected = await apple.connectionStatus() == "connected"
    }

    // MARK: ICS

    /// Throws the validation error so the field can show it inline.
    func addICSFeed(_ url: String, slot: ICSSlot) async throws {
        try await ics.setFeedURL(url, slot: slot)
        onFeedChanged(slot)
        await refreshIfAuthorized()
    }

    func removeICSFeed(_ slot: ICSSlot) async {
        try? ics.removeFeed(slot)
        onFeedChanged(slot)
        await refreshIfAuthorized()
    }
}
