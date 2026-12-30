import Foundation
import SwiftData
import AppKit
import SwiftUI
import Combine
import UniformTypeIdentifiers

@MainActor
final class BuddyPassService: ObservableObject {
    private let modelContext: ModelContext
    private let companionStore: CompanionStore

    init(modelContext: ModelContext, companionStore: CompanionStore) {
        self.modelContext = modelContext
        self.companionStore = companionStore
    }

    struct Snapshot {
        let buddyNumber: String
        let name: String
        let status: String
        let adopted: Date
        let daysTogether: Int
        let tasksFed: Int
        let focusedSeconds: Int
        let firstMealTitle: String?
        let snackTitle: String?
        let meetingsSurvived: Int
    }

    func snapshot() -> Snapshot {
        let tasks = (try? modelContext.fetch(FetchDescriptor<TaskItem>())) ?? []
        let completed = tasks.filter(\.isCompleted)
        let deleted = FedTask.notIn(tasks, (try? modelContext.fetch(FetchDescriptor<FedTask>())) ?? [])
        let sessions = (try? modelContext.fetch(FetchDescriptor<FocusSessionRecord>())) ?? []
        let focused = sessions
            .filter { $0.sessionType == .focus && ($0.status == .completed || $0.status == .interrupted || $0.status == .paused || $0.status == .running) }
            .reduce(0) { $0 + $1.actualFocusSeconds }
        let meetings = ((try? modelContext.fetch(FetchDescriptor<MeetingAttendanceRecord>())) ?? [])
            .filter(\.countedTowardSurvived)
            .count

        let cal = Calendar.current
        let todayCompleted = completed
            .filter { t in
                guard let c = t.completedAt else { return false }
                return cal.isDateInToday(c)
            }
            .sorted { ($0.completedAt ?? .distantPast) < ($1.completedAt ?? .distantPast) }

        let mood = companionStore.profile?.mood ?? .idle
        let status: String
        switch mood {
        case .focusing: status = "FOCUSING"
        case .resting, .timedBreak: status = "RESTING"
        case .meeting: status = "ON A CALL"
        case .hungry: status = "HUNGRY"
        case .fed: status = "FED"
        default:
            status = todayCompleted.isEmpty && !deleted.contains { cal.isDateInToday($0.completedAt) } ? "HUNGRY" : "FED"
        }

        return Snapshot(
            buddyNumber: companionStore.buddyNumberLabel,
            name: companionStore.profile?.name ?? "BOO",
            status: status,
            adopted: companionStore.profile?.adoptedAt ?? Date(),
            daysTogether: companionStore.daysTogether,
            tasksFed: completed.count + deleted.count,
            focusedSeconds: focused,
            firstMealTitle: todayCompleted.first?.title,
            snackTitle: completed.sorted { ($0.completedAt ?? .distantPast) > ($1.completedAt ?? .distantPast) }.first?.title,
            meetingsSurvived: meetings
        )
    }

    /// The exact card shown in the app, rendered at 3x (1920×1200). Aggregate metrics only: no task or meeting titles.
    func renderShareImage() -> CGImage? {
        let renderer = ImageRenderer(content: AchievementCardView(
            snap: snapshot(),
            look: CompanionLook(rawValue: companionStore.profile?.appearanceID ?? "") ?? .boo,
            outfit: companionStore.profile?.outfit ?? .none
        ))
        renderer.scale = 3
        renderer.isOpaque = false
        return renderer.cgImage
    }

    /// Non-modal so the notch (which collapses when the pointer leaves) never gets stuck behind a modal loop.
    /// `done` gets a status line, or nil if the user cancelled.
    func saveImage(done: @escaping (String?) -> Void) {
        guard let cg = renderShareImage(),
              let png = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:]) else {
            done("Could not render")
            return
        }
        let panel = NSSavePanel()
        panel.canCreateDirectories = true
        panel.allowedContentTypes = [.png]
        panel.nameFieldStringValue = "BOO-Buddy-Pass.png"
        panel.message = "Save Buddy Pass image"
        panel.level = .statusBar + 2 // above the floating notch
        NSApp.activate(ignoringOtherApps: true)
        panel.begin { response in
            guard response == .OK, let url = panel.url else { done(nil); return }
            do {
                try png.write(to: url, options: .atomic)
                done("Saved")
            } catch {
                NSLog("BOO: failed to save Buddy Pass image: \(error)")
                done("Not saved")
            }
        }
    }

    private func formatDuration(_ seconds: Int) -> String {
        let h = seconds / 3600
        let m = (seconds % 3600) / 60
        if h > 0 { return "\(h)h \(m)m" }
        return "\(m)m"
    }

    func recordMeetingSurvived(eventKey: String) {
        var descriptor = FetchDescriptor<MeetingAttendanceRecord>(
            predicate: #Predicate { $0.eventDedupeKey == eventKey }
        )
        if let existing = try? modelContext.fetch(descriptor).first {
            guard !existing.countedTowardSurvived else { return }
            existing.endedAt = Date()
            existing.countedTowardSurvived = true
        } else {
            let record = MeetingAttendanceRecord(eventDedupeKey: eventKey)
            record.endedAt = Date()
            record.countedTowardSurvived = true
            modelContext.insert(record)
        }
        try? modelContext.save()
        objectWillChange.send()
    }
}
