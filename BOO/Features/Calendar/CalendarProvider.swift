import Foundation

struct CalendarEventDTO: Identifiable, Equatable {
    var id: String { dedupeKey }
    let dedupeKey: String
    let eventID: String
    let calendarID: String
    let source: String
    let title: String
    let startAt: Date
    let endAt: Date
    let isAllDay: Bool
    let meetingURL: URL?
    let location: String?

    /// "30 min meeting between A and B", as Calendly names it, is "30 min meeting" where space is short. (Same rule as shortTitle in meeting.ts.)
    var shortTitle: String {
        title.replacingOccurrences(of: #"^(.*\b(?:meeting|call|chat|session|interview|min|mins|minutes?))\s+between\s.+$"#, with: "$1", options: [.regularExpression, .caseInsensitive])
    }
}

struct CalendarSourceInfo: Identifiable {
    let id: String
    let title: String
    let sourceLabel: String
    let isEnabled: Bool
}

protocol CalendarProvider: AnyObject {
    var providerID: String { get }
    func connectionStatus() async -> String
    func fetchEvents(from: Date, to: Date) async throws -> [CalendarEventDTO]
    func listCalendars() async throws -> [CalendarSourceInfo]
}
