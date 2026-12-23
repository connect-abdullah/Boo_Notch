import SwiftUI

/// The Claude tab: running Claude Code sessions, one per row, and the permissions they wait for.
struct ClaudeTabView: View {
    @EnvironmentObject var claude: ClaudeService

    var body: some View {
        Group { if claude.isConnected { list } else { intro } }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(RoundedRectangle(cornerRadius: BOOTheme.cardCorner, style: .continuous).fill(Color.black.opacity(0.3)))
    }

    private var intro: some View {
        VStack(spacing: 8) {
            Image(systemName: "terminal").font(.system(size: 24)).foregroundStyle(BOOTheme.primaryText)
            Text("See Claude Code from here").font(.system(size: 13, weight: .semibold)).foregroundStyle(BOOTheme.primaryText)
            Text("BOO tells you when a task is done, and lets you answer when Claude needs permission. It adds a small hook to Claude Code’s own settings file on this Mac. Nothing leaves this Mac.")
                .font(.system(size: 11)).foregroundStyle(BOOTheme.secondaryText).multilineTextAlignment(.center).frame(maxWidth: 440)
            if let e = claude.error { Text(e).font(.system(size: 11)).foregroundStyle(BOOTheme.warning) }
            ClaudeButton("Connect", prominent: true) { claude.connect() }.padding(.top, 2)
        }
        .padding(12)
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(claude.tasks.isEmpty ? "Connected to Claude Code" : "Claude Code tasks").font(.system(size: 11)).foregroundStyle(BOOTheme.secondaryText)
                Spacer()
                Button("Disconnect") { claude.disconnect() }.buttonStyle(.plain).font(.system(size: 11)).foregroundStyle(BOOTheme.accent)
                    .help("Takes BOO’s hook out of Claude Code’s settings")
            }
            if claude.tasks.isEmpty {
                Text("Nothing running. Tasks show here from their next message on.")
                    .font(.system(size: 11)).foregroundStyle(BOOTheme.secondaryText).frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView(showsIndicators: false) { VStack(spacing: 4) { ForEach(claude.tasks) { ClaudeRow(task: $0) } } }
            }
        }
        .padding(12)
    }
}

private struct ClaudeRow: View {
    @EnvironmentObject var claude: ClaudeService
    let task: ClaudeTask

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Circle().fill(color).frame(width: 8, height: 8)
                Text(task.title).font(.system(size: 12)).foregroundStyle(BOOTheme.primaryText).lineLimit(1).help(task.title)
                if !task.folder.isEmpty, task.folder != task.title {
                    Text(task.folder).font(.system(size: 10, design: .monospaced)).foregroundStyle(BOOTheme.secondaryText).lineLimit(1).layoutPriority(1)
                }
                Spacer(minLength: 8)
                TimelineView(.periodic(from: .now, by: 10)) { ctx in
                    Text(status(ctx.date)).font(.system(size: 11)).foregroundStyle(task.state == .waiting ? BOOTheme.warning : BOOTheme.secondaryText).fixedSize()
                }
                Button { claude.remove(task.id) } label: { Image(systemName: "xmark").font(.system(size: 9, weight: .semibold)).frame(width: 20, height: 20).contentShape(Rectangle()) }
                    .buttonStyle(.plain).foregroundStyle(BOOTheme.secondaryText).help("Remove from the list").accessibilityLabel("Remove \(task.title) from the list")
            }
            ForEach(task.requests) { ClaudePermissionView(request: $0, compact: false) }
            if !task.note.isEmpty {
                Text(task.note.replacingOccurrences(of: "\n", with: " ")).font(.system(size: 11)).foregroundStyle(BOOTheme.secondaryText).lineLimit(1).padding(.leading, 16).help(task.note)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white.opacity(0.05)))
    }

    private var color: Color {
        switch task.state {
        case .running: return BOOTheme.accent
        case .waiting: return BOOTheme.warning
        case .done: return BOOTheme.success
        case .failed: return Color(red: 0.90, green: 0.28, blue: 0.30)
        }
    }

    private func status(_ now: Date) -> String {
        let m = Int(max(0, now.timeIntervalSince(task.since)) / 60)
        let s = m < 60 ? "\(m) min" : "\(m / 60) h \(m % 60) min"
        switch task.state {
        case .waiting: return "Needs you"
        case .running: return m < 1 ? "Working" : "Working · \(s)"
        case .done: return m < 1 ? "Done" : "Done \(s) ago"
        case .failed: return "Stopped"
        }
    }
}

/// What Claude wants to do, and the answers. Shared by the alert under the notch and the Claude tab.
struct ClaudePermissionView: View {
    @EnvironmentObject var claude: ClaudeService
    let request: ClaudeRequest
    let compact: Bool

    var body: some View {
        let layout = compact ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
        layout {
            ViewThatFits(in: .vertical) {
                what
                ScrollView { what }
            }
            .frame(maxHeight: 72)
            .fixedSize(horizontal: false, vertical: true)
            .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(0.07)))
            HStack(spacing: 8) {
                ClaudeButton("Allow", prominent: true) { claude.answer(request.id, .allow) }
                if let always = request.always { ClaudeButton("Always allow") { claude.answer(request.id, .always) }.help("From now on, allow \(always)") }
                ClaudeButton("Deny") { claude.answer(request.id, .deny) }
            }
            .fixedSize()
        }
    }

    private var what: some View {
        (Text(request.verb + " ").foregroundStyle(BOOTheme.secondaryText) + Text(request.detail).foregroundStyle(BOOTheme.primaryText))
            .font(.system(size: 11, design: .monospaced))
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(8)
    }
}

struct ClaudeButton: View {
    let title: String, prominent: Bool, action: () -> Void
    init(_ title: String, prominent: Bool = false, action: @escaping () -> Void) { self.title = title; self.prominent = prominent; self.action = action }

    var body: some View {
        Button(action: action) {
            Text(title).font(.system(size: 11, weight: .medium)).padding(.horizontal, 12).frame(height: 28)
                .background(Capsule().fill(prominent ? BOOTheme.accent : Color.white.opacity(0.12)))
                .foregroundStyle(prominent ? BOOTheme.ink : BOOTheme.primaryText)
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// What Claude Code wants the user to know, hanging from the notch.
struct ClaudeAlertView: View {
    @EnvironmentObject var claude: ClaudeService
    let alert: ClaudeAlert
    let notchHeight: CGFloat
    let onOpen: () -> Void

    static let width: CGFloat = 340

    private var title: String {
        switch alert.kind {
        case .permission: return "Claude needs your permission"
        case .question: return "Claude needs you"
        case .done: return "Claude is done"
        case .failed: return "Claude stopped with an error"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                CompanionView(size: 28)
                Button(action: onOpen) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.system(size: 13, weight: .semibold)).foregroundStyle(BOOTheme.primaryText)
                        Text((alert.folder.isEmpty || alert.folder == alert.title ? "" : alert.folder + " · ") + alert.title)
                            .font(.system(size: 11)).foregroundStyle(BOOTheme.secondaryText).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain).help("Show in BOO")
                Button { claude.dismiss() } label: { Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).frame(width: 20, height: 20).contentShape(Rectangle()) }
                    .buttonStyle(.plain).foregroundStyle(BOOTheme.secondaryText).help("Dismiss").accessibilityLabel("Dismiss")
            }
            if let r = alert.request { ClaudePermissionView(request: r, compact: true) }
            else if !alert.note.isEmpty { Text(alert.note).font(.system(size: 11)).foregroundStyle(BOOTheme.primaryText).lineLimit(2) }
        }
        .padding(.horizontal, 14).padding(.top, notchHeight + 4).padding(.bottom, 14)
        .frame(width: Self.width)
        .background(NotchBlobBackground(bottomRadius: 22))
    }
}
