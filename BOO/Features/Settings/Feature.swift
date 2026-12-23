import SwiftUI

/// Every part of BOO that can be switched off. A feature is on unless its id is in `AppPreferences.disabledFeatures`,
/// so existing installs keep everything on.
enum Feature: String, CaseIterable, Identifiable {
    case tasks, focus, reminders, notepad, calendar, companion, buddyPass, insights, usageMeters, keepAwake, files, claude, hotkey
    var id: String { rawValue }

    var title: String {
        switch self {
        case .tasks: return "Tasks"
        case .focus: return "Focus timer"
        case .reminders: return "Reminders"
        case .notepad: return "Notepad"
        case .calendar: return "Calendar & meetings"
        case .companion: return "Companion"
        case .buddyPass: return "Buddy Pass"
        case .insights: return "Insights"
        case .usageMeters: return "Usage meters"
        case .keepAwake: return "Keep Awake"
        case .files: return "Files & AirDrop"
        case .claude: return "Claude Code"
        case .hotkey: return "Global shortcut"
        }
    }

    var detail: String {
        switch self {
        case .tasks: return "Task list card."
        case .focus: return "Pomodoro card and the running timer in the closed notch."
        case .reminders: return "Reminders card."
        case .notepad: return "Daily notepad card."
        case .calendar: return "Calendar card, and meeting alerts in the notch. Stops calendar syncing."
        case .companion: return "The animated companion in the header and the closed notch."
        case .buddyPass: return "Buddy Pass button."
        case .insights: return "Insights tab."
        case .usageMeters: return "Claude / Codex / Cursor meters. Stops usage refreshes."
        case .keepAwake: return "Keep Awake tab."
        case .files: return "Drop shelf and AirDrop tab; dragging a file to the notch opens it."
        case .claude: return "Tab with running tasks, and alerts under the notch. Off also disconnects it."
        case .hotkey: return "A keyboard shortcut (⌃⌥B unless you set another in General) toggles the notch from any app."
        }
    }

    static let minimal: Set<Feature> = []
    static let balanced: Set<Feature> = [.tasks, .focus, .notepad, .calendar, .companion, .files, .hotkey]
}

extension AppPreferences {
    func isOn(_ f: Feature) -> Bool { !disabledFeatures.contains(f.rawValue) }

    func setFeature(_ f: Feature, on: Bool) {
        if on { disabledFeatures.remove(f.rawValue) } else { disabledFeatures.insert(f.rawValue) }
    }

    /// Turns exactly `enabled` on and everything else off.
    func applyPreset(_ enabled: Set<Feature>) {
        disabledFeatures = Set(Feature.allCases.filter { !enabled.contains($0) }.map(\.rawValue))
    }
}

struct FeaturesSettingsView: View {
    @EnvironmentObject var preferences: AppPreferences
    @EnvironmentObject var container: DependencyContainer

    var body: some View {
        Form {
            Section("Presets") {
                HStack {
                    Button("Minimal") { preset(Feature.minimal, music: true, sounds: false) }
                    Button("Balanced") { preset(Feature.balanced, music: true, sounds: true) }
                    Button("Everything") { preset(Set(Feature.allCases), music: true, sounds: true) }
                }
                Text("Minimal keeps only the notch and music. Turn anything back on below.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Features") {
                ForEach(Feature.allCases) { f in
                    Toggle(isOn: Binding(get: { preferences.isOn(f) }, set: { preferences.setFeature(f, on: $0) })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(f.title)
                            Text(f.detail).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                Toggle("Music player", isOn: $preferences.musicEnabled)
                Toggle("Sound effects", isOn: $preferences.soundEffects)
                Toggle("BOO in the menu bar", isOn: Binding(
                    get: { preferences.showMenuBarIcon },
                    set: { container.setMenuBarIconVisible($0) }
                ))
            }
        }
        .formStyle(.grouped)
    }

    private func preset(_ enabled: Set<Feature>, music: Bool, sounds: Bool) {
        preferences.applyPreset(enabled)
        preferences.musicEnabled = music
        preferences.soundEffects = sounds
    }
}
