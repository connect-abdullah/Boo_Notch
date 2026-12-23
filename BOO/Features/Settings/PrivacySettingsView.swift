import SwiftUI
import AppKit

struct PrivacySettingsView: View {
    @EnvironmentObject var preferences: AppPreferences
    @EnvironmentObject var analytics: AnonymousAnalyticsManager
    @EnvironmentObject var container: DependencyContainer

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Privacy").font(.largeTitle.bold())
            Form {
                Toggle("Anonymous usage statistics", isOn: Binding(
                    get: { preferences.anonymousAnalytics && analytics.isConfigured },
                    set: { preferences.anonymousAnalytics = $0 && analytics.isConfigured }
                ))
                .disabled(!analytics.isConfigured)
                Text(analytics.isConfigured
                      ? "Opt-in aggregate events only — never task titles, notes, URLs, calendar content, or credentials."
                      : "Analytics switch is off/non-functional until an endpoint and privacy policy are configured.")
                    .font(.caption)
                    .foregroundStyle(.secondary)

                Button("Export local data (JSON)") {
                    let exporter = LocalExportService(context: container.persistence.mainContext)
                    guard let data = try? exporter.exportJSON() else { return }
                    let panel = NSSavePanel()
                    panel.nameFieldStringValue = "boo-export.json"
                    if panel.runModal() == .OK, let url = panel.url {
                        try? data.write(to: url)
                    }
                }
                Button("Delete local data…", role: .destructive) {
                    let alert = NSAlert()
                    alert.messageText = "Delete all local BOO data?"
                    alert.informativeText = "Tasks, focus history, notes, and cached events will be removed. Companion profile may remain. Sync with your PC is turned off; what is on the PC stays there."
                    alert.addButton(withTitle: "Delete")
                    alert.addButton(withTitle: "Cancel")
                    if alert.runModal() == .alertFirstButtonReturn {
                        container.syncService.removeAll() // first, so the deletion doesn't reach the PC
                        try? LocalExportService(context: container.persistence.mainContext).deleteAllUserData()
                        container.taskService.refresh()
                    }
                }
            }
            .formStyle(.grouped)
            .scrollDisabled(true)
        }
    }
}
