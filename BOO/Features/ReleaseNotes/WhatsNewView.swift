import SwiftUI

struct WhatsNewView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("What's New").font(.largeTitle.bold())
            Text("BOO 1.0.3").font(.title2.bold())
            Text("December 2026").foregroundStyle(.secondary)

            change("new", "442 animated pixel companions, from Pixel It Up by Wajahat Karim")
            change("new", "Search and browse companions by category")
            change("new", "Pixel-art outfits that fit each companion")
            change("new", "Update BOO from Settings → Support / About")
            change("better", "The Companion page keeps your preview, name and outfits in view while you browse")
            change("fixed", "Clicking near the notch no longer opens the Files tab; drag a file toward it to open")
        }
    }

    private func change(_ kind: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Text(kind.uppercased())
                .font(.system(size: 10, weight: .bold, design: .monospaced))
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Capsule().fill(BOOTheme.accent.opacity(0.25)))
            Text(text)
        }
    }
}

struct AboutSettingsView: View {
    @EnvironmentObject private var updates: UpdateService

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Support / About").font(.largeTitle.bold())
            LabeledContent("Version", value: UpdateService.currentVersion)
            LabeledContent("Build", value: Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1")
            LabeledContent("Updates") { updateStatus }
            Text("Contact Support: configure a project email to enable a prefilled composer. Until then, use Copy diagnostics from export.")
                .foregroundStyle(.secondary)
            Link("Privacy policy (configure URL)", destination: URL(string: "https://example.com/boo-privacy")!)
                .disabled(true)
            Divider()
            Button("Quit BOO", role: .destructive) { NSApp.terminate(nil) }
        }
        .task { await updates.check() }
    }

    private var updateStatus: some View {
        HStack(spacing: 8) {
            switch updates.state {
            case .checking:
                ProgressView().controlSize(.small)
                Text("Checking…")
            case .upToDate:
                Text("You're up to date")
                Button("Check again") { Task { await updates.check() } }
            case .available(let release):
                Text("\(release.version) is available")
                Link("Release notes", destination: release.htmlUrl)
                Button("Update now") { Task { await updates.install(release) } }
                    .buttonStyle(.borderedProminent)
            case .installing(let step):
                ProgressView().controlSize(.small)
                Text(step)
            case .failed(let message):
                Text(message).fixedSize(horizontal: false, vertical: true)
                Button("Try again") { Task { await updates.check() } }
            }
        }
    }
}
