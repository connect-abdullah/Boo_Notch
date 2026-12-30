import SwiftUI
import SwiftData

/// Insights screen for the expanded notch: last-7-days tasks and focus, streak and best hours.
struct InsightsView: View {
    @Query private var tasks: [TaskItem]
    @Query private var fed: [FedTask]
    @Query private var sessions: [FocusSessionRecord]
    @State private var mode: Mode = .tasks

    enum Mode: String, CaseIterable { case tasks = "Tasks", focus = "Focus" }

    private let cal = Calendar.current
    private var today: Date { cal.startOfDay(for: Date()) }
    private var days: [Date] { (0..<7).reversed().compactMap { cal.date(byAdding: .day, value: -$0, to: today) } }

    private var focusSessions: [FocusSessionRecord] { sessions.filter { $0.sessionType == .focus && $0.actualFocusSeconds > 0 } }

    private func deleted(on d: Date) -> Int { FedTask.notIn(tasks, fed).filter { cal.isDate($0.completedAt, inSameDayAs: d) }.count }
    private func completed(on d: Date) -> Int { tasks.filter { $0.completedAt.map { cal.isDate($0, inSameDayAs: d) } ?? false }.count + deleted(on: d) }
    private func planned(on d: Date) -> Int {
        tasks.filter {
            cal.isDate($0.createdAt, inSameDayAs: d) || ($0.dueAt.map { cal.isDate($0, inSameDayAs: d) } ?? false)
                || ($0.completedAt.map { cal.isDate($0, inSameDayAs: d) } ?? false)
        }.count + deleted(on: d)
    }
    private func focusMinutes(on d: Date) -> Int { focusSessions.filter { cal.isDate($0.startedAt, inSameDayAs: d) }.reduce(0) { $0 + $1.actualFocusSeconds } / 60 }
    private func isActive(_ d: Date) -> Bool { completed(on: d) > 0 || focusMinutes(on: d) > 0 }

    private var completedWeek: Int { days.reduce(0) { $0 + completed(on: $1) } }
    private var plannedWeek: Int { days.reduce(0) { $0 + planned(on: $1) } }
    private var completedPrevWeek: Int {
        (7..<14).compactMap { cal.date(byAdding: .day, value: -$0, to: today) }.reduce(0) { $0 + completed(on: $1) }
    }
    private var focusWeekMinutes: Int { days.reduce(0) { $0 + focusMinutes(on: $1) } }
    private var activeDays: Int { days.filter(isActive).count }

    private var streak: Int {
        var n = 0
        var d = isActive(today) ? today : cal.date(byAdding: .day, value: -1, to: today)!
        while isActive(d), n < 3650 { n += 1; d = cal.date(byAdding: .day, value: -1, to: d)! }
        return n
    }

    private var bestHour: String? {
        var byHour: [Int: Int] = [:]
        for s in focusSessions { byHour[cal.component(.hour, from: s.startedAt), default: 0] += s.actualFocusSeconds }
        guard let h = byHour.max(by: { $0.value < $1.value })?.key else { return nil }
        let start = cal.date(bySettingHour: h, minute: 0, second: 0, of: today)!
        let end = cal.date(bySettingHour: (h + 1) % 24, minute: 0, second: 0, of: today)!
        return "\(start.formatted(.dateTime.hour())) – \(end.formatted(.dateTime.hour()))"
    }

    private var headline: String {
        if completedWeek == 0 && focusWeekMinutes == 0 { return "Fresh start" }
        return completedWeek >= completedPrevWeek ? "Momentum is building" : "Room to bounce back"
    }

    private func duration(_ m: Int) -> String { m >= 60 ? "\(m / 60)h \(m % 60)m" : "\(m)m" }

    var body: some View {
        HStack(spacing: 10) {
            summaryCard.frame(width: 250)
            chartCard
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipped()
    }

    private var summaryCard: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(headline).font(.system(size: 14, weight: .bold))
            Text("Last 7 days").font(.system(size: 11, weight: .semibold))
            Text("\(completedWeek)").font(.system(size: 26, weight: .bold, design: .rounded))
            Text("Tasks completed").font(.system(size: 11, weight: .semibold))
            ProgressView(value: Double(completedWeek), total: Double(max(plannedWeek, 1))).tint(BOOTheme.ink)
            Text("of \(plannedWeek) planned").font(.system(size: 10)).foregroundStyle(BOOTheme.inkSecondary)
            Divider()
            stat("clock", "Focus time", duration(focusWeekMinutes))
            stat("calendar", "Active days", "\(activeDays) of 7")
            stat("flame", "Streak", streak == 1 ? "1 day" : "\(streak) days")
            stat("sun.max", "Best hours", bestHour ?? "–")
            Spacer(minLength: 0)
        }
        .foregroundStyle(BOOTheme.ink)
        .padding(10)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(RoundedRectangle(cornerRadius: BOOTheme.cardCorner, style: .continuous).fill(BOOTheme.tasksCard))
    }

    private func stat(_ icon: String, _ label: String, _ value: String) -> some View {
        HStack {
            Image(systemName: icon).font(.system(size: 11)).frame(width: 16)
            Text(label).font(.system(size: 11))
            Spacer()
            Text(value).font(.system(size: 11, weight: .bold))
        }
    }

    private var chartCard: some View {
        let values = days.map { mode == .tasks ? completed(on: $0) : focusMinutes(on: $0) }
        let planned = days.map { mode == .tasks ? max(self.planned(on: $0), completed(on: $0)) : focusMinutes(on: $0) }
        let top = max(planned.max() ?? 1, 1)
        return VStack(spacing: 6) {
            HStack {
                Picker("", selection: $mode) { ForEach(Mode.allCases, id: \.self) { Text($0.rawValue).tag($0) } }
                    .pickerStyle(.segmented).labelsHidden().frame(width: 150)
                Spacer()
                if let first = days.first, let last = days.last {
                    Text("\(first.formatted(.dateTime.day().month(.abbreviated))) – \(last.formatted(.dateTime.day().month(.abbreviated)))")
                        .font(.system(size: 10, weight: .semibold))
                }
            }
            HStack(alignment: .bottom, spacing: 12) {
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    VStack(spacing: 2) {
                        GeometryReader { geo in
                            ZStack(alignment: .bottom) {
                                RoundedRectangle(cornerRadius: 4).fill(BOOTheme.ink.opacity(0.22))
                                    .frame(height: geo.size.height * CGFloat(planned[i]) / CGFloat(top))
                                RoundedRectangle(cornerRadius: 4).fill(BOOTheme.ink)
                                    .frame(height: geo.size.height * CGFloat(values[i]) / CGFloat(top))
                            }
                            .frame(maxHeight: .infinity, alignment: .bottom)
                        }
                        Text(mode == .tasks ? "\(values[i])" : duration(values[i])).font(.system(size: 9, weight: .bold))
                        Text(d.formatted(.dateTime.weekday(.abbreviated))).font(.system(size: 10))
                        Text(d.formatted(.dateTime.day())).font(.system(size: 9)).foregroundStyle(BOOTheme.inkTertiary)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            HStack(spacing: 14) {
                legend("Completed", BOOTheme.ink)
                if mode == .tasks { legend("Planned", BOOTheme.ink.opacity(0.22)) }
                Spacer()
            }
        }
        .foregroundStyle(BOOTheme.ink)
        .padding(10)
        .frame(maxHeight: .infinity)
        .background(RoundedRectangle(cornerRadius: BOOTheme.cardCorner, style: .continuous).fill(Color(red: 0.70, green: 0.66, blue: 0.85)))
    }

    private func legend(_ text: String, _ color: Color) -> some View {
        HStack(spacing: 4) { RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 8, height: 8); Text(text).font(.system(size: 10, weight: .semibold)) }
    }
}
