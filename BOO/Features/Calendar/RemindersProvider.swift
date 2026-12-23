import Foundation
import EventKit
import AppKit

struct ReminderRow: Identifiable, Equatable {
    let id: String
    let listID: String
    let title: String
    let isCompleted: Bool
    let created: Date
    let due: Date?
    var hasTime = false
    var isUrgent = false

    /// Due today or earlier (overdue). Undated and future reminders are not "today".
    var isDueTodayOrOverdue: Bool {
        guard let due else { return false }
        return due < Calendar.current.startOfDay(for: Date()).addingTimeInterval(86_400)
    }
}

extension AppPreferences {
    /// What the Reminders card lists, here and on a paired PC.
    func listed(_ rows: [ReminderRow]) -> [ReminderRow] { remindersTodayOnly ? rows.filter(\.isDueTodayOrOverdue) : rows }
}

@MainActor
final class RemindersProvider: ObservableObject {
    /// Replaced with a fresh store once access is granted: a store created before the grant can keep
    /// returning no sources/lists for its whole lifetime.
    private var store = EKEventStore()
    private var wasConnected = false
    private var lastListIDs: [String] = []
    private var changeObserver: Any?
    @Published private(set) var diagnostics = ""
    @Published var status: String = "notDetermined"
    @Published var lists: [EKCalendar] = []
    @Published private(set) var items: [ReminderRow] = []
    @Published private(set) var errorMessage: String?
    /// Result of the last add/complete. Separate from `errorMessage` because every reload recomputes that one,
    /// which used to wipe a failed save's message before anyone could read it.
    @Published private(set) var actionError: String?

    init() {
        // iCloud/iPhone edits arrive as EKEventStoreChanged.
        changeObserver = NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.status == "connected" else { return }
                await self.reload(listIDs: self.lastListIDs)
            }
        }
    }

    /// Incomplete reminders plus ones completed today; the card hides completed ones after a short delay.
    func reload(listIDs: [String]) async {
        lastListIDs = listIDs
        refreshStatus()
        guard status == "connected" else { items = []; lists = []; wasConnected = false; diagnostics = "Access: \(status)"; return }
        if !wasConnected { store = EKEventStore(); wasConnected = true }
        store.refreshSourcesIfNecessary() // pull the latest iCloud changes (e.g. made on iPhone)
        lists = store.calendars(for: .reminder)
        let cals = lists.filter { listIDs.isEmpty || listIDs.contains($0.calendarIdentifier) }
        let startOfDay = Calendar.current.startOfDay(for: Date())
        let predicate = store.predicateForReminders(in: cals.isEmpty ? nil : cals)
        let rows: [ReminderRow] = await withCheckedContinuation { cont in
            store.fetchReminders(matching: predicate) { @Sendable reminders in
                let mapped = (reminders ?? []).compactMap { r -> ReminderRow? in
                    if r.isCompleted, (r.completionDate ?? .distantPast) < startOfDay { return nil }
                    return ReminderRow(id: r.calendarItemIdentifier, listID: r.calendar.calendarIdentifier,
                                       title: r.title ?? "Reminder", isCompleted: r.isCompleted,
                                       created: r.creationDate ?? .distantPast,
                                       due: r.dueDateComponents.flatMap { Calendar.current.date(from: $0) },
                                       hasTime: r.dueDateComponents?.hour != nil,
                                       isUrgent: (1...4).contains(r.priority))
                }
                cont.resume(returning: mapped)
            }
        }
        items = rows.sorted { $0.created < $1.created }
        errorMessage = lists.isEmpty
            ? "Access is granted, but macOS returned no Reminders lists. Turn on iCloud → Reminders (System Settings → Apple Account → iCloud), open the Reminders app once, then press Check again."
            : nil
        diagnostics = "\(lists.count) list\(lists.count == 1 ? "" : "s"), \(items.count) reminder\(items.count == 1 ? "" : "s") · checked \(Date().formatted(date: .omitted, time: .standard))"
    }

    func setCompleted(id: String, _ done: Bool, listIDs: [String]) async {
        actionError = nil
        guard let r = store.calendarItem(withIdentifier: id) as? EKReminder else {
            actionError = "That reminder is no longer in Reminders (it may have been deleted on another device)."
            await reload(listIDs: listIDs)
            return
        }
        r.isCompleted = done
        r.completionDate = done ? Date() : nil
        do { try store.save(r, commit: true) } catch { actionError = "Couldn’t update the reminder: \(error.localizedDescription)" }
        await reload(listIDs: listIDs)
    }

    /// Creates and saves a reminder in the chosen list (else the user's default list, which is usually iCloud so it
    /// syncs to iPhone). Returns false and sets `actionError` when it could not be saved.
    @discardableResult
    func add(title: String, date: Date? = nil, time: Date? = nil, urgent: Bool = false, listIDs: [String]) async -> Bool {
        guard create(title: title, date: date, time: time, urgent: urgent, listIDs: listIDs) != nil else { return false }
        await reload(listIDs: listIDs)
        return true
    }

    /// One written on a paired PC, where a due reminder always has a time.
    func create(title: String, due: Date?, listIDs: [String]) -> String? { create(title: title, date: due, time: due, urgent: false, listIDs: listIDs) }

    /// Ticks from a paired PC. True when something changed; one that is gone from Reminders is skipped.
    func setDone(_ done: [String: Bool]) -> Bool {
        var changed = false
        for (id, on) in done {
            guard let r = store.calendarItem(withIdentifier: id) as? EKReminder, r.isCompleted != on else { continue }
            r.isCompleted = on
            r.completionDate = on ? Date() : nil
            if (try? store.save(r, commit: true)) != nil { changed = true }
        }
        return changed
    }

    /// Saves a reminder and returns its id, or sets `actionError`.
    private func create(title: String, date: Date?, time: Date?, urgent: Bool, listIDs: [String]) -> String? {
        actionError = nil
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return nil }
        refreshStatus()
        guard status == "connected" else {
            actionError = "Reminders access is off, so nothing was saved. Allow BOO in System Settings → Privacy & Security → Reminders."
            return nil
        }
        if lists.isEmpty { lists = store.calendars(for: .reminder) }
        let writable = lists.filter { $0.allowsContentModifications }
        let target = writable.first { listIDs.contains($0.calendarIdentifier) }
        guard let cal = target ?? store.defaultCalendarForNewReminders() ?? writable.first else {
            actionError = "No Reminders list can be written to. Open the Reminders app and create one, then turn on iCloud → Reminders."
            return nil
        }
        let r = EKReminder(eventStore: store)
        r.title = t
        r.calendar = cal
        if urgent { r.priority = Int(EKReminderPriority.high.rawValue) }
        if date != nil || time != nil {
            let cl = Calendar.current
            var parts = cl.dateComponents([.year, .month, .day], from: date ?? Date())
            if let time {
                let hm = cl.dateComponents([.hour, .minute], from: time)
                parts.hour = hm.hour
                parts.minute = hm.minute
            }
            r.dueDateComponents = parts
            if time != nil, let when = cl.date(from: parts) { r.addAlarm(EKAlarm(absoluteDate: when)) }
        }
        do {
            try store.save(r, commit: true)
        } catch {
            actionError = "Couldn’t save the reminder to “\(cal.title)”: \(error.localizedDescription)"
            return nil
        }
        guard store.calendarItem(withIdentifier: r.calendarItemIdentifier) != nil else {
            actionError = "macOS accepted the reminder but it isn’t in “\(cal.title)”. Check iCloud → Reminders is on."
            return nil
        }
        return r.calendarItemIdentifier
    }

    func refreshStatus() {
        let s = EKEventStore.authorizationStatus(for: .reminder)
        switch s {
        case .fullAccess, .authorized: status = "connected"
        case .denied: status = "denied"
        case .restricted: status = "restricted"
        case .writeOnly: status = "writeOnly"
        case .notDetermined: status = "notDetermined"
        default: status = "unknown"
        }
    }

    /// Asks macOS only while the decision is still open; a recorded answer is never re-requested.
    func requestAccess() async -> Bool {
        refreshStatus()
        if status == "connected" { return true }
        guard status == "notDetermined" else { return false }
        NSApp.activate(ignoringOtherApps: true) // an accessory app's prompt can otherwise stay hidden
        do {
            let ok = try await store.requestFullAccessToReminders()
            refreshStatus()
            if ok { store = EKEventStore(); wasConnected = true; lists = store.calendars(for: .reminder) }
            return ok
        } catch {
            refreshStatus()
            errorMessage = "macOS couldn’t show or record the Reminders prompt: \(error.localizedDescription)"
            return false
        }
    }

    /// Clears BOO's own Reminders decision (tccutil, this bundle only) so macOS asks again. Needed after a
    /// reinstall: ad-hoc signed builds get a new identity each time, which can leave a stale entry behind.
    func resetPermissionAndAsk() async {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/tccutil")
        p.arguments = ["reset", "Reminders", Bundle.main.bundleIdentifier ?? "app.boo.companion"]
        try? p.run()
        p.waitUntilExit()
        store = EKEventStore()
        wasConnected = false
        _ = await requestAccess()
        await reload(listIDs: lastListIDs)
    }

    func loadLists() {
        refreshStatus()
        guard status == "connected" else { return }
        if !wasConnected { store = EKEventStore(); wasConnected = true }
        lists = store.calendars(for: .reminder)
    }

    func fetchOpenReminders(listIDs: [String]) async -> [(id: String, listID: String, title: String, due: Date?)] {
        guard status == "connected" else { return [] }
        let calendars = lists.filter { listIDs.isEmpty || listIDs.contains($0.calendarIdentifier) }
        let predicate = store.predicateForIncompleteReminders(
            withDueDateStarting: nil,
            ending: nil,
            calendars: calendars.isEmpty ? nil : calendars
        )
        return await withCheckedContinuation { cont in
            store.fetchReminders(matching: predicate) { @Sendable reminders in
                let mapped = (reminders ?? []).map { r in
                    (id: r.calendarItemIdentifier, listID: r.calendar.calendarIdentifier, title: r.title ?? "Reminder",
                     due: r.dueDateComponents.flatMap { Calendar.current.date(from: $0) })
                }
                cont.resume(returning: mapped)
            }
        }
    }

    func completeReminder(id: String) async -> Bool {
        guard status == "connected" else { return false }
        let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)
        return await withCheckedContinuation { cont in
            store.fetchReminders(matching: predicate) { @Sendable [store] items in
                guard let reminder = (items ?? []).first(where: { $0.calendarItemIdentifier == id }) else {
                    cont.resume(returning: false)
                    return
                }
                reminder.isCompleted = true
                reminder.completionDate = Date()
                do {
                    try store.save(reminder, commit: true)
                    cont.resume(returning: true)
                } catch {
                    cont.resume(returning: false)
                }
            }
        }
    }
}
