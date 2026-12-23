import AppKit
import SwiftUI
import Combine

/// A small black "drip" that falls from the notch shortly before a meeting, with the companion and a one-click join,
/// or when Claude Code has something to say, which goes first: it is short, or waits for an answer.
@MainActor
final class MeetingBlobController {
    private let meeting: MeetingStateCoordinator
    private let claude: ClaudeService
    private let companionStore: CompanionStore
    private let preferences: AppPreferences
    private let screenGeometry: ScreenGeometryProvider
    private let notchWindow: NotchWindowController
    private var panel: NSPanel?
    private let model = BlobModel()
    private var dismissed = Set<String>()
    private var cancellables = Set<AnyCancellable>()
    private var notchExpanded = false
    private var showsClaude = false

    init(meeting: MeetingStateCoordinator, claude: ClaudeService, companionStore: CompanionStore, preferences: AppPreferences, screenGeometry: ScreenGeometryProvider, notchWindow: NotchWindowController) {
        self.notchWindow = notchWindow
        self.meeting = meeting
        self.claude = claude
        self.companionStore = companionStore
        self.preferences = preferences
        self.screenGeometry = screenGeometry
        meeting.$uiState.receive(on: RunLoop.main).sink { [weak self] _ in self?.refresh() }.store(in: &cancellables)
        claude.$alert.removeDuplicates().receive(on: RunLoop.main).sink { [weak self] _ in self?.refresh() }.store(in: &cancellables)
        preferences.$meetingLeadMinutes.receive(on: RunLoop.main).sink { [weak self] _ in self?.refresh() }.store(in: &cancellables)
        NotificationCenter.default.publisher(for: .booNotchExpansionChanged).sink { [weak self] note in
            self?.notchExpanded = (note.object as? Bool) ?? false
            if self?.notchExpanded == true { self?.notchWindow.panelWindow?.alphaValue = 1 } // at once: the drip was standing in for it
            self?.refresh()
        }.store(in: &cancellables)
    }

    private var candidate: CalendarEventDTO? {
        guard !notchExpanded else { return nil }
        let event: CalendarEventDTO
        switch meeting.uiState {
        case .upcoming(let e, _), .starting(let e): event = e
        case .onCall, .none: return nil
        }
        let untilStart = event.startAt.timeIntervalSinceNow
        guard !event.isAllDay, !dismissed.contains(event.dedupeKey),
              untilStart <= TimeInterval(preferences.meetingLeadMinutes * 60), untilStart > -300 else { return nil }
        return event
    }

    private func refresh() {
        let news = notchExpanded ? nil : claude.alert
        // Reaching for Allow must not open the notch over it.
        if news != nil || showsClaude { notchWindow.suppressHoverExpand = news != nil }
        showsClaude = news != nil
        guard news != nil || candidate != nil else { hide(); return }
        model.claude = news
        model.event = news == nil ? candidate : nil
        show()
    }

    private func show() {
        if panel == nil {
            let p = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            p.isOpaque = false
            p.backgroundColor = .clear
            p.hasShadow = false
            p.level = .statusBar
            p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
            p.hidesOnDeactivate = false
            let view = MeetingBlobView(
                model: model,
                onJoin: { [weak self] e in self?.meeting.join(e); self?.hide() },
                onDismiss: { [weak self] e in self?.dismissed.insert(e.dedupeKey); self?.hide() },
                onOpenClaude: { [weak self] in
                    UserDefaults.standard.set("claude", forKey: "boo.notchTab")
                    self?.notchWindow.showExpanded()
                }
            )
            .environmentObject(claude)
            .environmentObject(companionStore)
            .environmentObject(preferences)
            let host = NSHostingView(rootView: view)
            host.sizingOptions = []
            p.contentView = host
            panel = p
        }
        let notch = screenGeometry.collapsedFrame(followActive: preferences.followActiveDisplay, contentWidth: 180)
        model.notchHeight = notch.height
        let size = model.claude == nil ? CGSize(width: 236, height: notch.height + 130) : CGSize(width: ClaudeAlertView.width, height: notch.height + 190)
        panel?.sharingType = preferences.hideFromScreenCapture ? .none : .readOnly
        // Top edge is the screen's top edge: the blob grows out of the notch, not below it.
        panel?.setFrame(NSRect(x: notch.midX - size.width / 2, y: notch.maxY - size.height, width: size.width, height: size.height), display: true)
        panel?.orderFrontRegardless()
        notchWindow.panelWindow?.alphaValue = 0 // the blob replaces the collapsed notch while it shows
        model.visible = true
    }

    private func hide() {
        guard panel?.isVisible == true else { return }
        model.visible = false
        let p = panel
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            if self?.model.visible == false { p?.orderOut(nil); self?.notchWindow.panelWindow?.alphaValue = 1 }
        }
    }
}

@MainActor
final class BlobModel: ObservableObject {
    @Published var event: CalendarEventDTO?
    @Published var claude: ClaudeAlert?
    @Published var visible = false
    var notchHeight: CGFloat = 32
}

private struct MeetingBlobView: View {
    @ObservedObject var model: BlobModel
    @EnvironmentObject var preferences: AppPreferences
    let onJoin: (CalendarEventDTO) -> Void
    let onDismiss: (CalendarEventDTO) -> Void
    let onOpenClaude: () -> Void

    var body: some View {
        ZStack(alignment: .top) {
            if model.claude != nil || model.event != nil {
                Group {
                    if let alert = model.claude { ClaudeAlertView(alert: alert, notchHeight: model.notchHeight, onOpen: onOpenClaude) }
                    else if let event = model.event { blob(event) }
                }
                    .scaleEffect(x: model.visible ? 1 : 0.35, y: model.visible ? 1 : 0.05, anchor: .top)
                    .opacity(model.visible ? 1 : 0)
                    .animation(preferences.reduceMotion ? nil : .interpolatingSpring(stiffness: 150, damping: 11), value: model.visible)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    private func blob(_ event: CalendarEventDTO) -> some View {
        let provider = event.meetingURL.map(MeetingProvider.init(url:))
        return HStack(spacing: 12) {
            CompanionView(size: 36)
                .frame(width: 44, height: 44)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.white.opacity(0.1)))
            VStack(alignment: .leading, spacing: 4) {
                Text(preferences.showEventTitles ? event.title : "Meeting")
                    .font(.system(size: 14, weight: .bold)).foregroundStyle(.white).lineLimit(4).fixedSize(horizontal: false, vertical: true)
                TimelineView(.periodic(from: .now, by: 15)) { ctx in
                    Text(subtitle(event, now: ctx.date))
                        .font(.system(size: 11, weight: .medium)).foregroundStyle(Color.white.opacity(0.62))
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let provider {
                    Button { onJoin(event) } label: {
                        Label(provider.joinLabel, systemImage: "video.fill")
                            .font(.system(size: 11, weight: .bold))
                            .padding(.horizontal, 10).padding(.vertical, 4)
                            .background(Capsule().fill(Color(red: 0.88, green: 0.62, blue: 0.34)))
                            .foregroundStyle(BOOTheme.ink)
                    }
                    .buttonStyle(.plain)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.leading, 14).padding(.trailing, 26).padding(.top, model.notchHeight - 2).padding(.bottom, 8)
        .frame(width: 236)
        .background(NotchBlobBackground(bottomRadius: 28))
        .overlay(alignment: .topTrailing) {
            Button { onDismiss(event) } label: { Image(systemName: "xmark").font(.system(size: 9, weight: .bold)) }
                .buttonStyle(.plain).foregroundStyle(Color.white.opacity(0.45))
                .padding(.top, model.notchHeight + 2).padding(.trailing, 10)
        }
    }

    private func subtitle(_ e: CalendarEventDTO, now: Date) -> String {
        let secs = e.startAt.timeIntervalSince(now)
        let time = e.startAt.formatted(.dateTime.hour().minute())
        if secs <= 0 { return "Starting now · \(time)" }
        return "Starts in \(max(1, Int((secs / 60).rounded(.up)))) min · \(time)"
    }
}
