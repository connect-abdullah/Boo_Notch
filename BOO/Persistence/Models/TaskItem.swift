import Foundation
import SwiftData

enum TaskSource: String, Codable {
    case local
    case reminder
}

enum TaskPriority: String, Codable, CaseIterable {
    case none
    case low
    case medium
    case high
}

@Model
final class TaskItem {
    @Attribute(.unique) var id: UUID
    var title: String
    var notes: String?
    var urlString: String?
    var createdAt: Date
    var updatedAt: Date
    var completedAt: Date?
    var dueAt: Date?
    var priorityRaw: String
    var isCompleted: Bool
    var sortOrder: Int
    var totalFocusSeconds: Int
    var sourceRaw: String
    var sourceRecordID: String?
    var sourceListID: String?
    var isActiveFocus: Bool

    var priority: TaskPriority {
        get { TaskPriority(rawValue: priorityRaw) ?? .none }
        set { priorityRaw = newValue.rawValue }
    }

    var source: TaskSource {
        get { TaskSource(rawValue: sourceRaw) ?? .local }
        set { sourceRaw = newValue.rawValue }
    }

    var url: URL? {
        guard let urlString, let u = URL(string: urlString),
              let scheme = u.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else { return nil }
        return u
    }

    var domainLabel: String? {
        url?.host
    }

    init(
        id: UUID = UUID(),
        title: String,
        notes: String? = nil,
        urlString: String? = nil,
        dueAt: Date? = nil,
        priority: TaskPriority = .none,
        sortOrder: Int = 0,
        source: TaskSource = .local,
        sourceRecordID: String? = nil,
        sourceListID: String? = nil
    ) {
        self.id = id
        self.title = title
        self.notes = notes
        self.urlString = urlString
        self.createdAt = Date()
        self.updatedAt = Date()
        self.completedAt = nil
        self.dueAt = dueAt
        self.priorityRaw = priority.rawValue
        self.isCompleted = false
        self.sortOrder = sortOrder
        self.totalFocusSeconds = 0
        self.sourceRaw = source.rawValue
        self.sourceRecordID = sourceRecordID
        self.sourceListID = sourceListID
        self.isActiveFocus = false
    }
}

/// A completed task that was deleted. It still counts as fed, so its id and time stay; its text doesn't.
@Model
final class FedTask {
    @Attribute(.unique) var id: UUID
    var completedAt: Date

    init(id: UUID, completedAt: Date) {
        self.id = id
        self.completedAt = completedAt
    }

    /// Call before deleting a task.
    static func keep(_ task: TaskItem, in context: ModelContext) {
        guard task.isCompleted else { return }
        context.insert(FedTask(id: task.id, completedAt: task.completedAt ?? task.updatedAt))
    }

    /// Leaves out a task that came back in a sync (edited on one computer after it was deleted on the other).
    static func notIn(_ tasks: [TaskItem], _ fed: [FedTask]) -> [FedTask] {
        let listed = Set(tasks.map(\.id))
        return fed.filter { !listed.contains($0.id) }
    }
}
