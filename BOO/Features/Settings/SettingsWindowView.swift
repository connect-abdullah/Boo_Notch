import SwiftUI

struct SettingsWindowView: View {
    @State private var section: SettingsSection = .general

    var body: some View {
        GeometryReader { geo in
            let narrow = geo.size.width < 780
            let sidebarWidth: CGFloat = narrow ? max(140, geo.size.width * 0.28) : 200

            HStack(spacing: 0) {
                sidebar(width: sidebarWidth)
                    .frame(width: sidebarWidth)
                    .frame(maxHeight: .infinity)
                    .background(Color(nsColor: .controlBackgroundColor))

                Divider()

                Group {
                    if section == .companion {
                        CompanionSettingsView().padding(narrow ? 14 : 22) // fills the window and scrolls its own grid
                    } else {
                        ScrollView {
                            detail
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(narrow ? 14 : 22)
                                .frame(minWidth: 0)
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(nsColor: .windowBackgroundColor))
                .id(section)
            }
        }
        .frame(minWidth: 560, minHeight: 420)
        .booDisableWritingTools()
    }

    private func sidebar(width: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("BOO")
                .font(.headline)
                .padding(.horizontal, 14)
                .padding(.top, 14)
                .padding(.bottom, 10)

            ScrollView {
                VStack(spacing: 2) {
                    ForEach(SettingsSection.allCases) { item in
                        Button {
                            section = item
                        } label: {
                            Label {
                                Text(item.rawValue)
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.75)
                            } icon: {
                                Image(systemName: item.icon)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(section == item ? Color.accentColor.opacity(0.18) : Color.clear)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(section == item ? Color.primary : Color.secondary)
                    }
                }
                .padding(.horizontal, 6)
            }

            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private var detail: some View {
        Group {
            switch section {
            case .general: GeneralSettingsView()
            case .features: FeaturesSettingsView()
            case .focus: FocusSettingsView()
            case .tasks: TasksSettingsView()
            case .calendar: CalendarSettingsView()
            case .reminders: RemindersSettingsView()
            case .companion: EmptyView() // laid out above, outside the page's scroll view
            case .buddyPass: BuddyPassSettingsView()
            case .providers: ProviderSettingsView()
            case .sync: SyncSettingsView()
            case .keepAwake: KeepAwakeSettingsView()
            case .privacy: PrivacySettingsView()
            case .whatsNew: WhatsNewView()
            case .about: AboutSettingsView()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .environment(\.dynamicTypeSize, .medium)
    }
}
