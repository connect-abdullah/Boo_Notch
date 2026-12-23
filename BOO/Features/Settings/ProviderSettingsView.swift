import SwiftUI

struct ProviderSettingsView: View {
    @EnvironmentObject var usage: UsageAggregator

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Provider Accounts").font(.largeTitle.bold())
            ProviderCard(id: .claude, connection: usage.claude.connection)
            ProviderCard(id: .cursor, connection: usage.cursor.connection,
                         extra: AnyView(Button("Open Cursor dashboard") { usage.cursor.openOfficialUsagePage() }))
            ProviderCard(id: .codex, connection: usage.codex.connection)

            Button("Refresh now") { Task { await usage.refreshAll() } }
        }
        .task { await usage.refreshAll() }
    }
}

/// One provider: its own status and its own Connect/Disconnect. Connected means BOO is syncing it AND the provider's
/// own CLI confirms the sign-in, so the button always reflects reality.
private struct ProviderCard: View {
    let id: UsageProviderID
    @ObservedObject var connection: CLIConnection
    var extra: AnyView? = nil
    @EnvironmentObject var usage: UsageAggregator
    @EnvironmentObject var preferences: AppPreferences
    @State private var pending = false

    private var syncing: Bool {
        switch id {
        case .claude: return preferences.showClaudeMeter
        case .cursor: return preferences.showCursorMeter
        case .codex: return preferences.showCodexMeter
        }
    }
    private var connected: Bool { syncing && connection.state == .connected }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(id.displayName).font(.headline)
                Spacer()
                statusLabel
            }
            if connected, SharedSignIns.shared[id] != nil { Text("Signed in through your PC.").font(.caption).foregroundStyle(.secondary) }
            if connected, let snap = usage.snapshots[id] { UsageSectionView(snap: snap) }
            switch connection.state {
            case .waiting:
                HStack(spacing: 8) { ProgressView().controlSize(.small); Text(connection.detail) }
                Button("Cancel") { connection.cancel() }
            case .failed(let msg):
                Text(msg).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
                connectButton
            default:
                if connected {
                    Button("Disconnect") { Task { await usage.disconnect(id) } }
                } else {
                    connectButton
                }
            }
            if let extra { extra }
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color.secondary.opacity(0.08)))
        .task { await connection.check() }
        .onChange(of: connection.state) { _, new in
            guard pending else { return }
            switch new {
            case .connected: pending = false; usage.connect(id)
            case .failed, .notInstalled, .signedOut, .unknown: pending = false
            default: break
            }
        }
    }

    /// Already signed in: BOO starts syncing at once. Otherwise the sign-in runs, and syncing starts only when
    /// the provider's own CLI confirms it.
    private var connectButton: some View {
        Button("Connect") {
            if connection.state == .connected { usage.connect(id); return }
            pending = true
            connection.connect()
        }
    }

    private var statusLabel: some View {
        let (text, color): (String, Color) = {
            if connected { return ("Connected", .green) }
            switch connection.state {
            case .waiting: return ("Signing in…", .orange)
            default: return ("Not connected", .secondary)
            }
        }()
        return Text(text).font(.caption.weight(.semibold)).foregroundStyle(color)
    }
}
