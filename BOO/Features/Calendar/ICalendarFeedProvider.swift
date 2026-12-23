import Foundation

/// One subscription slot per calendar vendor, so each integration has its own link, status and error.
enum ICSSlot: String, CaseIterable, Identifiable {
    case google, outlook, apple, other
    var id: String { rawValue }

    var title: String {
        switch self {
        case .google: return "Google Calendar"
        case .outlook: return "Outlook Calendar"
        case .apple: return "Apple Calendar (iCloud)"
        case .other: return "Other ICS feed"
        }
    }
    var icon: String {
        switch self {
        case .google: return "g.circle.fill"
        case .outlook: return "envelope.circle.fill"
        case .apple: return "apple.logo"
        case .other: return "link.circle.fill"
        }
    }
    var placeholder: String {
        switch self {
        case .google: return "https://calendar.google.com/calendar/ical/…/basic.ics"
        case .outlook: return "https://outlook.office365.com/owa/calendar/…/calendar.ics"
        case .apple: return "webcal://p01-caldav.icloud.com/published/2/…"
        case .other: return "https://…/calendar.ics"
        }
    }
    var steps: String {
        switch self {
        case .google: return "Google Calendar → Settings → your calendar → Integrate calendar → copy “Secret address in iCal format”."
        case .outlook: return "Outlook on the web → Settings → Calendar → Shared calendars → Publish a calendar → copy the ICS link."
        case .apple: return "Calendar app → right-click a calendar → Share Calendar → Public Calendar → copy the link (webcal:// works)."
        case .other: return "Any https:// or webcal:// link that serves an .ics file."
        }
    }
    var helpURL: URL? {
        switch self {
        case .google: return URL(string: "https://calendar.google.com/calendar/u/0/r/settings")
        case .outlook: return URL(string: "https://outlook.office.com/calendar/options/calendar/SharedCalendars")
        case .apple: return URL(string: "https://support.apple.com/guide/calendar/share-calendars-icl1022/mac")
        case .other: return nil
        }
    }
}

enum ICSError: LocalizedError {
    case badURL, http(Int), notCalendar, network(String)
    var errorDescription: String? {
        switch self {
        case .badURL: return "That doesn’t look like a calendar link. Use an https:// or webcal:// address."
        case .http(let c): return "The server answered \(c). Check the link is still published."
        case .notCalendar: return "The link opened, but it isn’t an ICS calendar."
        case .network(let m): return "Couldn’t reach the calendar: \(m)"
        }
    }
}

@MainActor
final class ICalendarFeedProvider: CalendarProvider {
    let providerID = "ics"
    private let keychain: KeychainStore
    private let legacyAccount = "calendar.ics.feedURL"

    init(keychain: KeychainStore) {
        self.keychain = keychain
    }

    private func account(_ slot: ICSSlot) -> String { "calendar.ics.feed.\(slot.rawValue)" }
    private let combinedAccount = "calendar.ics.feeds"
    private var feeds: [String: String]?

    /// All feed links live in ONE Keychain item, loaded once. Older builds stored one item per slot (plus a legacy
    /// one), which meant up to five separate reads, each able to prompt; they are migrated here the first time.
    private func loadFeeds() -> [String: String] {
        if let feeds { return feeds }
        var loaded: [String: String] = [:]
        if let json = keychain.getOptional(account: combinedAccount),
           let dict = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: String] {
            loaded = dict
        } else {
            for slot in ICSSlot.allCases { if let v = keychain.getOptional(account: account(slot)) { loaded[slot.rawValue] = v } }
            // Pre-1.0.3 single feed lives on in the "Other" slot.
            if loaded[ICSSlot.other.rawValue] == nil, let v = keychain.getOptional(account: legacyAccount) { loaded[ICSSlot.other.rawValue] = v }
            if !loaded.isEmpty, saveFeeds(loaded) {
                for slot in ICSSlot.allCases { try? keychain.delete(account: account(slot)) }
                try? keychain.delete(account: legacyAccount)
            }
        }
        feeds = loaded
        return loaded
    }

    @discardableResult
    private func saveFeeds(_ dict: [String: String]) -> Bool {
        guard let data = try? JSONSerialization.data(withJSONObject: dict), let json = String(data: data, encoding: .utf8) else { return false }
        do { try keychain.set(json, account: combinedAccount); feeds = dict; return true } catch { return false }
    }

    func feedURL(_ slot: ICSSlot) -> String? { loadFeeds()[slot.rawValue] }

    var configuredSlots: [ICSSlot] { ICSSlot.allCases.filter { feedURL($0) != nil } }

    func connectionStatus() async -> String {
        configuredSlots.isEmpty ? "disconnected" : "connected"
    }

    /// webcal(s):// is just https with a hint for the OS; fetch it as http(s).
    static func normalize(_ raw: String) -> URL? {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = s.lowercased()
        if lower.hasPrefix("webcals://") { s = "https://" + s.dropFirst(10) }
        else if lower.hasPrefix("webcal://") { s = "https://" + s.dropFirst(9) }
        guard let url = URL(string: s), let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https", url.host != nil else { return nil }
        return url
    }

    /// Validates by actually downloading the feed, so a bad link fails here, not silently later.
    func setFeedURL(_ raw: String, slot: ICSSlot) async throws {
        guard let url = Self.normalize(raw) else { throw ICSError.badURL }
        _ = try await download(url)
        var all = loadFeeds()
        all[slot.rawValue] = url.absoluteString
        guard saveFeeds(all) else { throw ICSError.network("Couldn’t save the link to the Keychain.") }
    }

    /// A link from a paired PC, which has already checked it.
    func adopt(_ url: String?, slot: ICSSlot) -> Bool {
        var all = loadFeeds()
        all[slot.rawValue] = url
        return saveFeeds(all)
    }

    func removeFeed(_ slot: ICSSlot) throws {
        var all = loadFeeds()
        all[slot.rawValue] = nil
        saveFeeds(all)
    }

    func listCalendars() async throws -> [CalendarSourceInfo] {
        configuredSlots.map {
            CalendarSourceInfo(id: "ics-\($0.rawValue)", title: $0.title, sourceLabel: "ICS", isEnabled: true)
        }
    }

    func fetchEvents(from: Date, to: Date) async throws -> [CalendarEventDTO] {
        var all: [CalendarEventDTO] = []
        for slot in configuredSlots {
            all.append(contentsOf: (try? await fetchEvents(slot: slot, from: from, to: to)) ?? [])
        }
        return all
    }

    func fetchEvents(slot: ICSSlot, from: Date, to: Date) async throws -> [CalendarEventDTO] {
        guard let raw = feedURL(slot), let url = Self.normalize(raw) else { return [] }
        let text = try await download(url)
        return ICalParser.parse(text: text, rangeStart: from, rangeEnd: to, calendarID: "ics-\(slot.rawValue)", source: "ics-\(slot.rawValue)")
    }

    private func download(_ url: URL) async throws -> String {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        req.setValue("text/calendar, */*", forHTTPHeaderField: "Accept")
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            if let http = resp as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                throw ICSError.http(http.statusCode)
            }
            guard let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1),
                  text.contains("BEGIN:VCALENDAR") else { throw ICSError.notCalendar }
            return text
        } catch let e as ICSError {
            throw e
        } catch {
            throw ICSError.network(error.localizedDescription)
        }
    }
}

/// Small RFC 5545 reader: line unfolding, TZID/UTC/floating/all-day dates, escapes,
/// RECURRENCE-ID overrides, EXDATE and the common RRULE shapes (DAILY/WEEKLY+BYDAY/MONTHLY/YEARLY,
/// INTERVAL, COUNT, UNTIL). shortcut: no BYMONTHDAY/BYSETPOS/RDATE; upgrade if feeds need them.
enum ICalParser {
    private struct Prop { var params: [String: String]; var value: String }

    static func parse(
        text: String, rangeStart: Date, rangeEnd: Date,
        calendarID: String = "ics-feed", source: String = "ics"
    ) -> [CalendarEventDTO] {
        let unfolded = text
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\n ", with: "")
            .replacingOccurrences(of: "\n\t", with: "")
        var events: [[String: [Prop]]] = []
        var current: [String: [Prop]]?
        for line in unfolded.split(separator: "\n", omittingEmptySubsequences: true) {
            if line == "BEGIN:VEVENT" { current = [:]; continue }
            if line == "END:VEVENT" { if let c = current { events.append(c) }; current = nil; continue }
            guard current != nil, let colon = line.firstIndex(of: ":") else { continue }
            let head = line[..<colon].split(separator: ";", omittingEmptySubsequences: false)
            let name = head[0].uppercased()
            var params: [String: String] = [:]
            for p in head.dropFirst() {
                let kv = p.split(separator: "=", maxSplits: 1)
                if kv.count == 2 { params[kv[0].uppercased()] = String(kv[1]).trimmingCharacters(in: CharacterSet(charactersIn: "\"")) }
            }
            current?[name, default: []].append(Prop(params: params, value: String(line[line.index(after: colon)...])))
        }

        // Instances replaced by a RECURRENCE-ID override must not also be generated.
        var overridden = Set<String>()
        for e in events {
            if let uid = e["UID"]?.first?.value, let rid = e["RECURRENCE-ID"]?.first, let d = date(rid) {
                overridden.insert("\(uid)|\(Int(d.start.timeIntervalSince1970))")
            }
        }

        var out: [CalendarEventDTO] = []
        for e in events {
            if e["STATUS"]?.first?.value.uppercased() == "CANCELLED" { continue }
            guard let startProp = e["DTSTART"]?.first, let start = date(startProp) else { continue }
            let uid = e["UID"]?.first?.value ?? UUID().uuidString
            let allDay = start.allDay
            var duration: TimeInterval = allDay ? 86400 : 3600
            if let endProp = e["DTEND"]?.first, let end = date(endProp) {
                duration = max(0, end.start.timeIntervalSince(start.start))
            }
            let title = unescape(e["SUMMARY"]?.first?.value ?? "Untitled")
            let location = e["LOCATION"]?.first.map { unescape($0.value) }
            let desc = e["DESCRIPTION"]?.first.map { unescape($0.value) } ?? ""
            let meeting = MeetingProvider.bestURL(in: [e["URL"]?.first?.value ?? "", location ?? "", desc].joined(separator: " "))

            var starts: [Date] = [start.start]
            if let rule = e["RRULE"]?.first?.value {
                let exdates = Set((e["EXDATE"] ?? []).flatMap { $0.value.split(separator: ",") }.compactMap {
                    date(Prop(params: $0.contains("T") ? (e["EXDATE"]?.first?.params ?? [:]) : ["VALUE": "DATE"], value: String($0)))
                }.map { Int($0.start.timeIntervalSince1970) })
                starts = expand(rule: rule, first: start, tz: startProp.params["TZID"].flatMap(TimeZone.init(identifier:)) ?? (start.utc ? TimeZone(identifier: "UTC")! : .current),
                                until: rangeEnd).filter { !exdates.contains(Int($0.timeIntervalSince1970)) }
            }
            for s in starts {
                let end = s.addingTimeInterval(duration)
                if end < rangeStart || s > rangeEnd { continue }
                if e["RECURRENCE-ID"] == nil, overridden.contains("\(uid)|\(Int(s.timeIntervalSince1970))") { continue }
                out.append(CalendarEventDTO(
                    dedupeKey: "ics:\(uid):\(Int(s.timeIntervalSince1970))",
                    eventID: uid, calendarID: calendarID, source: source,
                    title: title, startAt: s, endAt: end, isAllDay: allDay,
                    meetingURL: meeting, location: location
                ))
            }
        }
        return out
    }

    // MARK: dates

    private struct Parsed { let start: Date; let allDay: Bool; let utc: Bool }

    private static func date(_ p: Prop) -> Parsed? {
        let v = p.value.trimmingCharacters(in: .whitespaces)
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        if v.count == 8 || p.params["VALUE"] == "DATE" {
            df.timeZone = .current
            df.dateFormat = "yyyyMMdd"
            return df.date(from: String(v.prefix(8))).map { Parsed(start: $0, allDay: true, utc: false) }
        }
        let utc = v.hasSuffix("Z")
        df.timeZone = utc ? TimeZone(identifier: "UTC") : (p.params["TZID"].flatMap(TimeZone.init(identifier:)) ?? .current)
        df.dateFormat = "yyyyMMdd'T'HHmmss"
        return df.date(from: String(v.replacingOccurrences(of: "Z", with: "").prefix(15))).map { Parsed(start: $0, allDay: false, utc: utc) }
    }

    private static func expand(rule: String, first: Parsed, tz: TimeZone, until rangeEnd: Date) -> [Date] {
        var kv: [String: String] = [:]
        for part in rule.split(separator: ";") {
            let p = part.split(separator: "=", maxSplits: 1)
            if p.count == 2 { kv[p[0].uppercased()] = String(p[1]) }
        }
        guard let freq = kv["FREQ"] else { return [first.start] }
        let interval = max(1, Int(kv["INTERVAL"] ?? "") ?? 1)
        let count = Int(kv["COUNT"] ?? "")
        var limit = rangeEnd
        if let u = kv["UNTIL"], let ud = date(Prop(params: [:], value: u)) { limit = min(limit, ud.start.addingTimeInterval(86400)) }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = first.allDay ? .current : tz
        let comp: Calendar.Component
        switch freq {
        case "DAILY": comp = .day
        case "WEEKLY": comp = .weekOfYear
        case "MONTHLY": comp = .month
        case "YEARLY": comp = .year
        default: return [first.start]
        }
        let dayCodes = ["SU": 1, "MO": 2, "TU": 3, "WE": 4, "TH": 5, "FR": 6, "SA": 7]
        let byDay = (kv["BYDAY"] ?? "").split(separator: ",").compactMap { dayCodes[String($0.suffix(2))] }
        var result: [Date] = []
        var n = 0
        var emitted = 0
        while n < 2000 {
            guard let base = cal.date(byAdding: comp, value: n * interval, to: first.start) else { break }
            var candidates = [base]
            if comp == .weekOfYear, !byDay.isEmpty {
                let weekday = cal.component(.weekday, from: base)
                candidates = byDay.compactMap { cal.date(byAdding: .day, value: $0 - weekday, to: base) }.sorted()
            }
            for c in candidates where c >= first.start {
                if let count, emitted >= count { return result }
                if c > limit { return result }
                result.append(c)
                emitted += 1
            }
            if base > limit { break }
            n += 1
        }
        return result
    }

    // MARK: text

    private static func unescape(_ s: String) -> String {
        s.replacingOccurrences(of: "\\n", with: "\n").replacingOccurrences(of: "\\N", with: "\n")
            .replacingOccurrences(of: "\\,", with: ",").replacingOccurrences(of: "\\;", with: ";")
            .replacingOccurrences(of: "\\\\", with: "\\")
    }
}
