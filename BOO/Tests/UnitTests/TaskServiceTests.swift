import XCTest
@testable import BOO

@MainActor
final class TaskServiceTests: XCTestCase {
    func testCreateCompleteAndURLValidation() throws {
        let persistence = PersistenceController(inMemory: true)
        let service = TaskService(modelContext: persistence.mainContext)
        service.addTask(title: "Ship BOO", urlString: "https://example.com/x")
        XCTAssertEqual(service.openTasks.count, 1)
        service.addTask(title: "Bad", urlString: "javascript:alert(1)")
        // Invalid URL rejected entirely for that add — title-only would need separate path; invalid URL blocks add
        XCTAssertEqual(service.openTasks.count, 1)
        let task = try XCTUnwrap(service.openTasks.first)
        XCTAssertEqual(task.domainLabel, "example.com")
        service.complete(task)
        XCTAssertTrue(task.isCompleted)
        XCTAssertEqual(service.openTasks.count, 0)
        // Completed tasks stay listed (strikethrough in UI), not removed.
        XCTAssertEqual(service.listedTasks.count, 1)
        XCTAssertTrue(service.listedTasks[0].isCompleted)
    }

    func testCompletedTaskKeepsPosition() {
        let persistence = PersistenceController(inMemory: true)
        let service = TaskService(modelContext: persistence.mainContext)
        for t in ["A", "B", "C"] { service.addTask(title: t) }
        let before = service.listedTasks.map(\.title)
        service.complete(service.listedTasks[0])
        XCTAssertEqual(service.listedTasks.map(\.title), before)
        service.clearCompleted()
        XCTAssertEqual(service.listedTasks.count, 2)
    }

    func testOnlyOneActiveFocus() throws {
        let persistence = PersistenceController(inMemory: true)
        let service = TaskService(modelContext: persistence.mainContext)
        service.addTask(title: "A")
        service.addTask(title: "B")
        let a = service.openTasks[0]
        let b = service.openTasks[1]
        service.setActiveFocus(a)
        service.setActiveFocus(b)
        XCTAssertFalse(a.isActiveFocus)
        XCTAssertTrue(b.isActiveFocus)
    }

    func testCompletedTaskLingersThreeSecondsWhenHidden() async throws {
        let key = "boo.showCompletedTasks"
        let saved = UserDefaults.standard.object(forKey: key)
        UserDefaults.standard.set(false, forKey: key)
        defer { if let saved { UserDefaults.standard.set(saved, forKey: key) } else { UserDefaults.standard.removeObject(forKey: key) } }
        let persistence = PersistenceController(inMemory: true) // must outlive the service
        let service = TaskService(modelContext: persistence.mainContext)
        service.addTask(title: "Quick")
        service.complete(service.listedTasks[0])
        XCTAssertEqual(service.listedTasks.count, 1) // still shown (struck through)
        try await Task.sleep(for: .seconds(3.4))
        XCTAssertEqual(service.listedTasks.count, 0) // then gone, data kept
        XCTAssertEqual(service.tasks.count, 1)
    }

    func testDeletedCompletedTasksStayFed() throws {
        let persistence = PersistenceController(inMemory: true)
        let context = persistence.mainContext
        let service = TaskService(modelContext: context)
        let pass = BuddyPassService(modelContext: context, companionStore: CompanionStore(modelContext: context))
        for t in ["A", "B", "C", "Open"] { service.addTask(title: t) }
        for t in service.openTasks where t.title != "Open" { service.complete(t) }
        XCTAssertEqual(pass.snapshot().tasksFed, 3)
        service.delete(try XCTUnwrap(service.tasks.first { $0.title == "A" }))
        XCTAssertEqual(pass.snapshot().tasksFed, 3, "the delete button on a completed task")
        service.clearCompleted()
        XCTAssertEqual(pass.snapshot().tasksFed, 3, "Delete all completed tasks")
        service.delete(try XCTUnwrap(service.tasks.first))
        XCTAssertEqual(pass.snapshot().tasksFed, 3, "a task that was never done was never fed")
        XCTAssertTrue(service.tasks.isEmpty)
    }
}
