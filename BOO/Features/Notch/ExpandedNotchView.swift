import SwiftUI

private struct CardColumn: Identifiable { let id: String; let view: AnyView }

struct ExpandedNotchView: View {
    @EnvironmentObject var container: DependencyContainer
    @EnvironmentObject var companionStore: CompanionStore
    @EnvironmentObject var buddyPass: BuddyPassService
    @State private var showBuddyPass = false
    /// The open tab ("" = main) lives outside the view, so it survives the notch closing and reopening.
    @AppStorage("boo.notchTab") private var tab = ""
    private var showInsights: Bool { get { shownTab == "insights" } nonmutating set { tab = newValue ? "insights" : "" } }
    private var showKeepAwake: Bool { get { shownTab == "keepAwake" } nonmutating set { tab = newValue ? "keepAwake" : "" } }
    private var showMusic: Bool { get { shownTab == "music" } nonmutating set { tab = newValue ? "music" : "" } }
    private var showFiles: Bool { get { shownTab == "files" } nonmutating set { tab = newValue ? "files" : "" } }
    @EnvironmentObject var preferences: AppPreferences
    @EnvironmentObject var claude: ClaudeService
    private var showClaude: Bool { get { shownTab == "claude" } nonmutating set { tab = newValue ? "claude" : "" } }

    /// The tab actually on screen. With every main card switched off (the Minimal preset) the main tab would be blank,
    /// so the first tab that is switched on takes its place.
    private var shownTab: String {
        if isAvailable(tab) { return tab }
        let hasCards = [Feature.tasks, .focus, .reminders, .notepad, .calendar].contains { preferences.isOn($0) }
        return hasCards ? "" : ["music", "files", "claude", "insights", "keepAwake"].first(where: isAvailable) ?? ""
    }

    private func isAvailable(_ tab: String) -> Bool {
        switch tab {
        case "music": return preferences.musicEnabled
        case "files": return preferences.isOn(.files)
        case "claude": return preferences.isOn(.claude)
        case "insights": return preferences.isOn(.insights)
        case "keepAwake": return preferences.isOn(.keepAwake)
        default: return false
        }
    }

    var body: some View {
        ZStack {
            VStack(spacing: 10) {
                header
                if showInsights || showKeepAwake || showFiles || showClaude || (showMusic && preferences.musicEnabled) {
                    GeometryReader { geo in
                        Group {
                            if showInsights { InsightsView() }
                            else if showFiles { FilesView() }
                            else if showClaude { ClaudeTabView() }
                            else if showMusic { MusicPlayerView() }
                            else { KeepAwakeCardView(keepAwake: container.keepAwakeManager, preferences: container.preferences) }
                        }
                            .frame(height: geo.size.height) // exactly the free space: a tab never grows over the header or usage strip
                            .clipped()
                    }
                    .frame(maxHeight: .infinity)
                } else {
                    GeometryReader { geo in
                        let cols = visibleColumns
                        let columns = max(1, min(cols.count, columnCount(for: geo.size.width)))
                        let rows = max(1, (cols.count + columns - 1) / columns)
                        let gridItems = Array(repeating: GridItem(.flexible(minimum: 140), spacing: 10), count: columns)
                        ScrollView(.vertical, showsIndicators: false) {
                            LazyVGrid(columns: gridItems, spacing: 10) {
                                ForEach(cols) { col in
                                    col.view
                                        .frame(height: cardMinHeight(rows: rows, height: geo.size.height))
                                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                                }
                            }
                            .frame(maxWidth: .infinity)
                        }
                    }
                    .frame(maxHeight: .infinity)
                }
                UsageMeterStrip()
            }
            .padding(12)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(
                RoundedRectangle(cornerRadius: BOOTheme.panelCorner, style: .continuous)
                    .fill(BOOTheme.panelBackground.opacity(0.96))
                    .overlay(
                        RoundedRectangle(cornerRadius: BOOTheme.panelCorner, style: .continuous)
                            .stroke(BOOTheme.panelBorder, lineWidth: 1)
                    )
            )
            .padding(4)
            .allowsHitTesting(!showBuddyPass)

            if showBuddyPass {
                Color.black.opacity(0.45)
                    .ignoresSafeArea()
                    .onTapGesture { showBuddyPass = false }
                BuddyPassView(onClose: { showBuddyPass = false })
                    .environmentObject(companionStore)
                    .environmentObject(buddyPass)
                    .frame(maxWidth: 420)
                    .padding(20)
            }
        }
    }

    private func columnCount(for width: CGFloat) -> Int {
        if width < 520 { return 1 }
        if width < 780 { return 2 }
        return 4
    }

    /// Grid columns for the cards that are switched on (Focus and Reminders share one column).
    private var visibleColumns: [CardColumn] {
        var out: [CardColumn] = []
        if preferences.isOn(.tasks) { out.append(CardColumn(id: "tasks", view: AnyView(TasksCardView()))) }
        let stack = (preferences.isOn(.focus) ? 1 : 0) + (preferences.isOn(.reminders) ? 1 : 0)
        if stack > 0 {
            out.append(CardColumn(id: "stack", view: AnyView(VStack(spacing: 10) {
                if preferences.isOn(.focus) { FocusCardView() }
                if preferences.isOn(.reminders) { RemindersCardView(reminders: container.calendarSyncService.reminders) }
            })))
        }
        if preferences.isOn(.notepad) { out.append(CardColumn(id: "notepad", view: AnyView(NotepadCardView()))) }
        if preferences.isOn(.calendar) { out.append(CardColumn(id: "calendar", view: AnyView(CalendarCardView()))) }
        return out
    }

    private func cardMinHeight(rows: Int, height: CGFloat) -> CGFloat {
        let available = max(height - 8, 140)
        return max(150, available / CGFloat(rows) - 8) // cards fill the grid; only the 10pt stack spacing separates them from the usage strip
    }

    private var header: some View {
        HStack(spacing: 10) {
            if preferences.isOn(.companion) { CompanionView(size: 28) } // same animated companion as the collapsed notch
            VStack(alignment: .leading, spacing: 1) {
                Text(companionStore.profile?.name ?? "BOO")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(BOOTheme.primaryText)
                Text(companionStore.buddyNumberLabel)
                    .font(BOOTheme.pixelLabel)
                    .foregroundStyle(BOOTheme.secondaryText)
            }
            Spacer()
            if preferences.isOn(.insights) {
                Button { showInsights.toggle() } label: {
                    Image(systemName: "chart.bar.xaxis")
                }
                .help("Insights")
                .buttonStyle(.plain)
                .foregroundStyle(showInsights ? BOOTheme.accent : BOOTheme.secondaryText)
            }

            if preferences.isOn(.files) {
                Button { showFiles.toggle() } label: {
                    Image(systemName: "tray.and.arrow.down")
                }
                .help("Files & AirDrop")
                .buttonStyle(.plain)
                .foregroundStyle(showFiles ? BOOTheme.accent : BOOTheme.secondaryText)
            }

            if preferences.musicEnabled {
                Button { showMusic.toggle() } label: {
                    Image(systemName: "music.note")
                }
                .help("Music")
                .buttonStyle(.plain)
                .foregroundStyle(showMusic ? BOOTheme.accent : BOOTheme.secondaryText)
            }

            if preferences.isOn(.claude) {
                Button { showClaude.toggle() } label: {
                    Image(systemName: "terminal")
                        .overlay(alignment: .topTrailing) {
                            if claude.tasks.contains(where: { $0.state == .waiting }) { Circle().fill(BOOTheme.warning).frame(width: 6, height: 6).offset(x: 3, y: -3) }
                        }
                }
                .help("Claude Code")
                .buttonStyle(.plain)
                .foregroundStyle(showClaude ? BOOTheme.accent : BOOTheme.secondaryText)
            }

            if preferences.isOn(.keepAwake) {
                KeepAwakeHeaderButton(keepAwake: container.keepAwakeManager, selected: showKeepAwake) {
                    showKeepAwake.toggle()
                }
            }

            if preferences.isOn(.buddyPass) {
                Button { showBuddyPass = true } label: {
                    Image(systemName: "person.crop.rectangle")
                }
                .help("Buddy Pass")
                .buttonStyle(.plain)
                .foregroundStyle(BOOTheme.accent)
            }

            Button { container.preferences.soundEffects.toggle() } label: {
                Image(systemName: container.preferences.soundEffects ? "speaker.wave.2.fill" : "speaker.slash")
            }
            .help("Sound effects")
            .buttonStyle(.plain)
            .foregroundStyle(BOOTheme.secondaryText)

            Button { container.mainWindowController.show() } label: {
                Image(systemName: "gearshape")
            }
            .help("Settings")
            .buttonStyle(.plain)
            .foregroundStyle(BOOTheme.secondaryText)

            Button {
                showBuddyPass = false
                container.notchWindowController.showCollapsed()
            } label: {
                Image(systemName: "xmark")
            }
            .help("Collapse")
            .buttonStyle(.plain)
            .foregroundStyle(BOOTheme.secondaryText)
        }
    }
}

/// Observes the manager itself so the cup fills in the moment Keep Awake turns on.
private struct KeepAwakeHeaderButton: View {
    @ObservedObject var keepAwake: KeepAwakeManager
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: keepAwake.isActive ? "cup.and.saucer.fill" : "cup.and.saucer")
        }
        .help("Keep Awake")
        .buttonStyle(.plain)
        .foregroundStyle(selected || keepAwake.isActive ? BOOTheme.accent : BOOTheme.secondaryText)
    }
}
