import Foundation

enum SettingsSection: String, CaseIterable, Identifiable {
    case general = "General"
    case features = "Features"
    case focus = "Focus"
    case tasks = "Tasks"
    case calendar = "Calendar"
    case reminders = "Reminders"
    case companion = "Companion"
    case buddyPass = "Buddy Pass"
    case providers = "Provider Accounts"
    case sync = "Sync with PC"
    case keepAwake = "Keep Awake"
    case privacy = "Privacy"
    case whatsNew = "What's New"
    case about = "Support / About"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .general: return "gearshape"
        case .features: return "switch.2"
        case .focus: return "timer"
        case .tasks: return "checklist"
        case .calendar: return "calendar"
        case .reminders: return "bell"
        case .companion: return "face.smiling"
        case .buddyPass: return "person.crop.rectangle"
        case .providers: return "chart.bar"
        case .sync: return "arrow.triangle.2.circlepath"
        case .keepAwake: return "cup.and.saucer"
        case .privacy: return "hand.raised"
        case .whatsNew: return "sparkles"
        case .about: return "info.circle"
        }
    }
}
