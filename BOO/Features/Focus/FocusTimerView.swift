import SwiftUI
import AppKit
import EventKit

struct FocusCardView: View {
    @EnvironmentObject var focusTimer: FocusTimerEngine
    @EnvironmentObject var companionStore: CompanionStore

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Pomodoro")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(Color.white.opacity(0.9))
                Spacer()
                Text(statusLabel)
                    .font(BOOTheme.pixelLabel)
                    .foregroundStyle(Color.white.opacity(0.75))
            }

            Spacer(minLength: 0)
            Text(focusTimer.formattedRemaining())
                .font(.system(size: 26, weight: .medium, design: .monospaced))
                .foregroundStyle(Color.white)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            Spacer(minLength: 0)

            HStack(spacing: 8) {
                Button(action: primaryAction) {
                    Label(primaryTitle, systemImage: primaryIcon)
                        .font(.system(size: 10, weight: .semibold))
                        .padding(.horizontal, 10)
                        .frame(height: 22)
                        .background(Capsule().fill(Color.white.opacity(0.92)))
                        .foregroundStyle(Color.black.opacity(0.8))
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .help(primaryTitle)

                Button { focusTimer.reset(confirmLoss: true) } label: {
                    Image(systemName: "arrow.counterclockwise")
                        .frame(width: 22, height: 22)
                        .background(Circle().fill(Color.white.opacity(0.16)))
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.white.opacity(focusTimer.state == .idle ? 0.35 : 0.9))
                .disabled(focusTimer.state == .idle)
                .help("Reset timer")

                Button {
                    focusTimer.startBreak(long: false)
                    companionStore.setMood(.timedBreak)
                } label: {
                    Text("Break").font(BOOTheme.pixelLabel)
                        .padding(.horizontal, 9)
                        .frame(height: 22)
                        .background(Capsule().fill(Color.white.opacity(0.16)))
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.white.opacity(0.9))
                .help("Start a break")
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(RoundedRectangle(cornerRadius: BOOTheme.cardCorner).fill(BOOTheme.focusCard))
        .layoutPriority(0)
    }

    private var statusLabel: String {
        switch focusTimer.state {
        case .runningFocus: return "Focus"
        case .pausedManual: return "Paused"
        case .timedBreak(let long): return long ? "Long break" : "Short break"
        case .completed: return "Session done"
        case .idle: return "Ready"
        }
    }

    private var primaryTitle: String {
        switch focusTimer.state {
        case .runningFocus: return "Pause"
        case .pausedManual, .completed, .idle: return "Start"
        case .timedBreak: return "Pause"
        }
    }

    private var primaryIcon: String {
        switch focusTimer.state {
        case .runningFocus, .timedBreak: return "pause.fill"
        default: return "play.fill"
        }
    }

    private func primaryAction() {
        switch focusTimer.state {
        case .runningFocus, .timedBreak:
            focusTimer.pause(reason: .manual)
            companionStore.setMood(.resting)
        case .pausedManual:
            focusTimer.resume()
            companionStore.setMood(.focusing)
        case .idle, .completed:
            focusTimer.startFocus(for: nil)
            companionStore.setMood(.focusing)
        }
    }
}

/// Compact, Apple-Reminders-style card backed by EventKit; independent of the focus timer.
struct RemindersCardView: View {
    @ObservedObject var reminders: RemindersProvider
    @EnvironmentObject var preferences: AppPreferences
    @State private var draft = ""

    private var ids: [String] { preferences.enabledReminderListIDs }
    /// Just-checked reminders stay visible (struck through) for 3s before they leave the list.
    @State private var lingering: Set<String> = []
    private var shown: [ReminderRow] {
        preferences.listed(reminders.items).filter { !$0.isCompleted || lingering.contains($0.id) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Reminders").font(.system(size: 12, weight: .bold))
                Spacer()
                if reminders.status == "connected" {
                    Text("\(shown.filter { !$0.isCompleted }.count)")
                        .font(BOOTheme.pixelLabel).foregroundStyle(BOOTheme.inkSecondary)
                }
            }
            if reminders.status == "connected" {
                if shown.isEmpty {
                    Text("All clear").font(.system(size: 11, weight: .medium))
                        .foregroundStyle(BOOTheme.inkSecondary)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ScrollView(showsIndicators: false) {
                        VStack(spacing: 0) {
                            ForEach(shown) { item in row(item) }
                        }
                    }
                }
                if let err = reminders.actionError ?? reminders.errorMessage {
                    Text(err).font(.system(size: 9)).foregroundStyle(Color(red: 0.7, green: 0.1, blue: 0.1)).lineLimit(3)
                }
                composer
            } else {
                VStack(spacing: 6) {
                    Text(reminders.status == "denied" || reminders.status == "restricted" ? "Reminders access is off. Enable BOO in System Settings → Privacy & Security → Reminders." : "Show your Apple Reminders here.")
                        .font(.system(size: 11)).foregroundStyle(BOOTheme.inkSecondary).multilineTextAlignment(.center)
                    if reminders.status != "denied" && reminders.status != "restricted" {
                        Button("Allow access") { Task { _ = await reminders.requestAccess(); await reminders.reload(listIDs: ids) } }
                            .buttonStyle(.plain).font(.system(size: 11, weight: .bold)).underline()
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .foregroundStyle(BOOTheme.ink)
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(RoundedRectangle(cornerRadius: BOOTheme.cardCorner).fill(BOOTheme.reminderCard))
        .task { await reminders.reload(listIDs: ids) }
        .onReceive(NotificationCenter.default.publisher(for: .EKEventStoreChanged)) { _ in
            Task { await reminders.reload(listIDs: ids) }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            Task { await reminders.reload(listIDs: ids) }
        }
        .onChange(of: ids) { _, _ in Task { await reminders.reload(listIDs: ids) } }
    }

    // MARK: New reminder input

    @State private var dueDate: Date?
    @State private var dueTime: Date?
    @State private var urgent = false
    @State private var showDate = false
    @State private var showTime = false
    @State private var saving = false

    private var composer: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                FocusableTextField(text: $draft, placeholder: "New Reminder", fontSize: 8, onSubmit: add)
                    .frame(height: 22)
                // The three options sit together at the trailing edge.
                HStack(spacing: 0) {
                    optionButton("calendar", active: dueDate != nil, help: "Date") { showDate = true }
                        .popover(isPresented: $showDate, arrowEdge: .bottom) { datePopover }
                    optionButton("clock", active: dueTime != nil, help: "Time") { showTime = true }
                        .popover(isPresented: $showTime, arrowEdge: .bottom) { timePopover }
                    optionButton(urgent ? "exclamationmark.circle.fill" : "exclamationmark.circle", active: urgent, help: "Urgent",
                                 tint: Color(red: 0.82, green: 0.15, blue: 0.15)) { urgent.toggle() }
                }
            }
            .padding(.horizontal, 8)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.6)))
            if dueDate != nil || dueTime != nil {
                HStack(spacing: 8) {
                    if let dueDate {
                        chip(dueDate.formatted(.dateTime.month(.abbreviated).day()), icon: "calendar") { self.dueDate = nil }
                    }
                    if let dueTime {
                        chip(dueTime.formatted(date: .omitted, time: .shortened), icon: "clock") { self.dueTime = nil }
                    }
                }
                .padding(.leading, 8)
            }
        }
    }

    private func optionButton(_ icon: String, active: Bool, help: String, tint: Color = BOOTheme.ink, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 11, weight: .medium))
                .foregroundStyle(active ? tint : BOOTheme.inkSecondary)
                .frame(width: 18, height: 22).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(help)
        .accessibilityLabel(help)
    }

    private func chip(_ text: String, icon: String, remove: @escaping () -> Void) -> some View {
        HStack(spacing: 3) {
            Image(systemName: icon).font(.system(size: 8))
            Text(text).font(.system(size: 10, weight: .semibold))
            Button(action: remove) { Image(systemName: "xmark").font(.system(size: 7, weight: .bold)) }
                .buttonStyle(.plain).help("Remove")
        }
        .foregroundStyle(BOOTheme.inkSecondary)
    }

    private var datePopover: some View {
        VStack(spacing: 8) {
            DatePicker("", selection: Binding(get: { dueDate ?? Date() }, set: { dueDate = $0 }), displayedComponents: .date)
                .datePickerStyle(.graphical).labelsHidden()
            HStack {
                Button("Remove") { dueDate = nil; showDate = false }.disabled(dueDate == nil)
                Spacer()
                Button("Done") { if dueDate == nil { dueDate = Date() }; showDate = false }.keyboardShortcut(.defaultAction)
            }
        }
        .padding(12).frame(width: 240)
    }

    private var timePopover: some View {
        VStack(spacing: 8) {
            TimeDialer(time: Binding(get: { dueTime ?? Self.defaultTime() }, set: { dueTime = $0 }))
            HStack {
                Button("Remove") { dueTime = nil; showTime = false }.disabled(dueTime == nil)
                Spacer()
                Button("Done") { if dueTime == nil { dueTime = Self.defaultTime() }; showTime = false }.keyboardShortcut(.defaultAction)
            }
        }
        .padding(12).frame(width: 220)
    }

    /// Next whole hour.
    private static func defaultTime() -> Date {
        let c = Calendar.current
        return c.date(bySetting: .minute, value: 0, of: c.date(byAdding: .hour, value: 1, to: Date()) ?? Date()) ?? Date()
    }

    private func row(_ item: ReminderRow) -> some View {
        HStack(alignment: .top, spacing: 4) {
            TaskCheckbox(isChecked: item.isCompleted, diameter: 11, hit: 18) {
                let done = !item.isCompleted
                if done { lingering.insert(item.id) } else { lingering.remove(item.id) }
                Task {
                    await reminders.setCompleted(id: item.id, done, listIDs: ids)
                    if done {
                        try? await Task.sleep(for: .seconds(3))
                        withAnimation(.easeOut(duration: 0.25)) { _ = lingering.remove(item.id) }
                    }
                }
            }
            Text((item.isUrgent && !item.isCompleted ? "! " : "") + item.title)
                .font(.system(size: 8, weight: .medium))
                .strikethrough(item.isCompleted)
                .foregroundStyle(item.isCompleted ? BOOTheme.inkTertiary : BOOTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 4)
        }
    }

    private func add() {
        let title = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty, !saving else { return }
        saving = true
        let (d, t, u) = (dueDate, dueTime, urgent)
        Task {
            // Reset only once the reminder is really saved; on failure the text stays and the error shows.
            if await reminders.add(title: title, date: d, time: t, urgent: u, listIDs: ids) {
                draft = ""; dueDate = nil; dueTime = nil; urgent = false
            }
            saving = false
        }
    }
}

/// Hour / minute / AM-PM columns. Each is a scrollable list; the selected row is highlighted and scrolled into view.
struct TimeDialer: View {
    @Binding var time: Date

    private var cal: Calendar { .current }
    private var hour24: Int { cal.component(.hour, from: time) }
    private var minute: Int { cal.component(.minute, from: time) }
    private var isPM: Bool { hour24 >= 12 }
    private var hour12: Int { hour24 % 12 == 0 ? 12 : hour24 % 12 }

    private func set(hour12 h: Int? = nil, minute m: Int? = nil, pm: Bool? = nil) {
        let newPM = pm ?? isPM
        let newH12 = h ?? hour12
        let h24 = (newH12 % 12) + (newPM ? 12 : 0)
        time = cal.date(bySettingHour: h24, minute: m ?? minute, second: 0, of: time) ?? time
    }

    var body: some View {
        HStack(spacing: 6) {
            column(Array(1...12), selected: hour12, label: { String($0) }) { set(hour12: $0) }
            Text(":").font(.system(size: 18, weight: .semibold))
            column(Array(0...59), selected: minute, label: { String(format: "%02d", $0) }) { set(minute: $0) }
            column([0, 1], selected: isPM ? 1 : 0, label: { $0 == 0 ? "AM" : "PM" }) { set(pm: $0 == 1) }
        }
        .frame(height: 132)
    }

    private func column(_ values: [Int], selected: Int, label: @escaping (Int) -> String, pick: @escaping (Int) -> Void) -> some View {
        ScrollViewReader { proxy in
            ScrollView(showsIndicators: false) {
                LazyVStack(spacing: 2) {
                    ForEach(values, id: \.self) { v in
                        Text(label(v))
                            .font(.system(size: 15, weight: v == selected ? .bold : .regular, design: .monospaced))
                            .frame(maxWidth: .infinity, minHeight: 28)
                            .background(RoundedRectangle(cornerRadius: 7).fill(v == selected ? Color.accentColor.opacity(0.22) : .clear))
                            .contentShape(Rectangle())
                            .onTapGesture { pick(v) }
                            .id(v)
                    }
                }
            }
            .onAppear { proxy.scrollTo(selected, anchor: .center) }
            .onChange(of: selected) { _, v in withAnimation(.easeOut(duration: 0.15)) { proxy.scrollTo(v, anchor: .center) } }
        }
    }
}
