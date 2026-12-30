import Foundation
import SwiftData
import Combine
import SwiftUI

@MainActor
final class TaskService: ObservableObject {
    private let modelContext: ModelContext
    @Published private(set) var tasks: [TaskItem] = []
    /// Tasks completed while "keep completed" is off stay listed (struck through) for a few seconds, then drop out.
    @Published private var lingering: Set<UUID> = []
    var showCompleted: Bool { UserDefaults.standard.object(forKey: "boo.showCompletedTasks") as? Bool ?? true }

    /// Tells sync which tasks are gone, so a paired PC deletes them too instead of bringing them back.
    var onDelete: ([UUID]) -> Void = { _ in }

    init(modelContext: ModelContext) {
        self.modelContext = modelContext
        refresh()
    }

    func refresh() {
        var descriptor = FetchDescriptor<TaskItem>(
            sortBy: [SortDescriptor(\.sortOrder), SortDescriptor(\.createdAt, order: .reverse)]
        )
        tasks = (try? modelContext.fetch(descriptor)) ?? []
    }

    var openTasks: [TaskItem] { tasks.filter { !$0.isCompleted } }
    var activeTask: TaskItem? { tasks.first(where: { $0.isActiveFocus && !$0.isCompleted }) }

    func addTask(title: String, urlString: String? = nil) {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if let urlString, !Self.isValidHTTPURL(urlString) { return }
        let order = (openTasks.map(\.sortOrder).min() ?? 1) - 1
        let item = TaskItem(title: trimmed, urlString: urlString, sortOrder: order)
        modelContext.insert(item)
        save()
        refresh()
    }

    func updateTitle(_ task: TaskItem, title: String) {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        task.title = trimmed
        task.updatedAt = Date()
        save()
        refresh()
    }

    func setURL(_ task: TaskItem, urlString: String?) {
        if let urlString, !Self.isValidHTTPURL(urlString) { return }
        task.urlString = urlString
        task.updatedAt = Date()
        save()
        refresh()
    }

    func complete(_ task: TaskItem) {
        task.isCompleted = true
        task.completedAt = Date()
        task.isActiveFocus = false
        task.updatedAt = Date()
        save()
        refresh()
        if !showCompleted { linger(task.id) }
    }

    private func linger(_ id: UUID) {
        lingering.insert(id)
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(3))
            withAnimation(.easeOut(duration: 0.25)) { _ = lingering.remove(id) }
        }
    }

    func reopen(_ task: TaskItem) {
        task.isCompleted = false
        task.completedAt = nil
        task.updatedAt = Date()
        save()
        refresh()
    }

    func delete(_ task: TaskItem) {
        onDelete([task.id])
        FedTask.keep(task, in: modelContext)
        modelContext.delete(task)
        save()
        refresh()
    }

    func setActiveFocus(_ task: TaskItem) {
        for t in tasks where t.isActiveFocus {
            t.isActiveFocus = false
        }
        task.isActiveFocus = true // not an edit: `updatedAt` decides whose text wins in a sync
        save()
        refresh()
    }

    func clearActiveFocus() {
        for t in tasks where t.isActiveFocus {
            t.isActiveFocus = false
        }
        save()
        refresh()
    }

    func reorder(from source: IndexSet, to destination: Int, visible: [TaskItem]) {
        var items = visible
        items.move(fromOffsets: source, toOffset: destination)
        for (idx, item) in items.enumerated() where item.sortOrder != idx {
            item.sortOrder = idx
            item.updatedAt = Date()
        }
        save()
        refresh()
    }

    func addFocusSeconds(_ seconds: Int, to taskID: UUID) {
        guard let task = tasks.first(where: { $0.id == taskID }) else { return }
        task.totalFocusSeconds += max(0, seconds)
        save()
        refresh()
    }

    func upsertReminderTask(
        sourceRecordID: String,
        sourceListID: String,
        title: String,
        isCompleted: Bool
    ) {
        if let existing = tasks.first(where: { $0.sourceRecordID == sourceRecordID }) {
            existing.title = title
            existing.isCompleted = isCompleted
            existing.completedAt = isCompleted ? (existing.completedAt ?? Date()) : nil
            existing.updatedAt = Date()
        } else if !isCompleted {
            let item = TaskItem(
                title: title,
                sortOrder: openTasks.count,
                source: .reminder,
                sourceRecordID: sourceRecordID,
                sourceListID: sourceListID
            )
            modelContext.insert(item)
        }
        save()
        refresh()
    }

    /// Completed tasks keep their original position (struck through), unless hidden in Settings.
    var listedTasks: [TaskItem] {
        tasks.filter { showCompleted || !$0.isCompleted || lingering.contains($0.id) }
            .sorted { ($0.sortOrder, $0.createdAt) < ($1.sortOrder, $1.createdAt) }
    }

    func clearCompleted() {
        let done = tasks.filter(\.isCompleted)
        onDelete(done.map(\.id))
        for task in done {
            FedTask.keep(task, in: modelContext)
            modelContext.delete(task)
        }
        save()
        refresh()
    }

    static func isValidHTTPURL(_ string: String) -> Bool {
        guard let url = URL(string: string),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              url.host != nil else { return false }
        return true
    }

    private func save() {
        try? modelContext.save()
    }
}
