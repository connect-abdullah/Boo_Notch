import Foundation
import SwiftData

@MainActor
final class PersistenceController {
    let container: ModelContainer
    var mainContext: ModelContext { container.mainContext }

    init(inMemory: Bool = false) {
        let schema = Schema([
            TaskItem.self,
            FedTask.self,
            FocusSessionRecord.self,
            CompanionProfile.self,
            DailyNote.self,
            CachedCalendarEvent.self,
            MeetingAttendanceRecord.self
        ])
        let config = ModelConfiguration(
            isStoredInMemoryOnly: inMemory,
            allowsSave: true
        )
        do {
            container = try ModelContainer(for: schema, configurations: [config])
        } catch {
            // Fallback in-memory if store is corrupted — preserve attempt without silent wipe of disk path documentation
            let fallback = ModelConfiguration(isStoredInMemoryOnly: true)
            container = try! ModelContainer(for: schema, configurations: [fallback])
            print("BOO: SwiftData store failed (\(error)). Using in-memory fallback.")
        }
    }
}
