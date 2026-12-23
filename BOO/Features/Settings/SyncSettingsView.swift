import SwiftUI

struct SyncSettingsView: View {
    @EnvironmentObject var sync: SyncService

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Sync with PC").font(.largeTitle.bold())
            Text("Keep BOO the same on this Mac and your Windows PC. The two talk directly over your own Wi-Fi, encrypted, with no account and no server.")
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            Form {
                Section {
                    ForEach(sync.peers) { peer in
                        LabeledContent {
                            Button("Remove") { sync.remove(peer.id) }
                        } label: {
                            Text(peer.name)
                            Text(status(peer))
                        }
                    }
                    if let p = sync.pairing { pairingRow(p) } else {
                        LabeledContent(sync.peers.isEmpty ? "No PC paired yet" : "Another PC") {
                            Button("Pair a PC") { sync.startPairing() }
                        }
                    }
                    if let e = sync.error { Text(e).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true) }
                } footer: {
                    Text("Both computers need to be awake, on the same network, with BOO open. Apart, each keeps working and they catch up the next time they meet. If macOS asks whether BOO may accept incoming connections, choose Allow.")
                }
                Section("What syncs") {
                    Text("Tasks, notes and finished focus sessions")
                    Text("Calendar links")
                    Text("Claude Code, Codex and Cursor sign-ins, for the usage meters")
                    Text("Apple Reminders: the lists BOO shows here appear on the PC, and ones you add or tick there are saved here")
                }
                Section {
                    Text("Your companion, notch settings and shortcut stay separate on each computer.").foregroundStyle(.secondary)
                }
            }
            .formStyle(.grouped)
            .scrollDisabled(true)
        }
    }

    private func status(_ peer: SyncPeer) -> String {
        if sync.connected.contains(peer.id) { return "Connected" }
        return sync.lastSync.map { "Not nearby · last synced \($0.formatted(.relative(presentation: .named)))" } ?? "Not nearby"
    }

    @ViewBuilder
    private func pairingRow(_ p: SyncService.Code) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { t in
            VStack(alignment: .leading, spacing: 8) {
                if p.expires > t.date {
                    Text("On your PC, open BOO → Settings → Sync with Mac and type this code:")
                    Text(p.code.text)
                        .font(.system(.title2, design: .monospaced).weight(.semibold))
                        .textSelection(.enabled)
                    Text("Works once, for \(Duration.seconds(p.expires.timeIntervalSince(t.date).rounded()).formatted(.time(pattern: .minuteSecond))) more.")
                        .font(.caption).foregroundStyle(.secondary)
                    Button("Cancel") { sync.cancelPairing() }
                } else {
                    Text("That code has expired.")
                    Button("Show a new code") { sync.startPairing() }
                }
            }
        }
    }
}
