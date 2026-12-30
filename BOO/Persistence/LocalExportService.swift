import Foundation
import SwiftData

@MainActor
final class LocalExportService {
    private let context: ModelContext

    init(context: ModelContext) {
        self.context = context
    }

    func exportJSON() throws -> Data {
        let tasks = try context.fetch(FetchDescriptor<TaskItem>())
        let sessions = try context.fetch(FetchDescriptor<FocusSessionRecord>())
        let payload: [String: Any] = [
            "exportedAt": ISO8601DateFormatter().string(from: Date()),
            "tasks": tasks.map { task -> [String: Any] in
                [
                    "id": task.id.uuidString,
                    "title": task.title,
                    "isCompleted": task.isCompleted,
                    "totalFocusSeconds": task.totalFocusSeconds,
                    "createdAt": ISO8601DateFormatter().string(from: task.createdAt)
                ]
            },
            "sessions": sessions.map { s -> [String: Any] in
                [
                    "id": s.id.uuidString,
                    "type": s.sessionTypeRaw,
                    "actualFocusSeconds": s.actualFocusSeconds,
                    "status": s.statusRaw
                ]
            }
        ]
        return try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
    }

    func deleteAllUserData() throws {
        try deleteAll(TaskItem.self)
        try deleteAll(FedTask.self)
        try deleteAll(FocusSessionRecord.self)
        try deleteAll(DailyNote.self)
        try deleteAll(CachedCalendarEvent.self)
        try deleteAll(MeetingAttendanceRecord.self)
        try context.save()
    }

    private func deleteAll<T: PersistentModel>(_ type: T.Type) throws {
        let items = try context.fetch(FetchDescriptor<T>())
        for item in items { context.delete(item) }
    }
}
