import SwiftUI

/// The chosen companion, its name and outfit stay on the left; the searchable gallery scrolls on the right.
struct CompanionSettingsView: View {
    @EnvironmentObject var companionStore: CompanionStore
    @EnvironmentObject var preferences: AppPreferences
    @State private var name = ""
    @State private var query = ""
    @State private var group: String?

    private var look: CompanionLook { CompanionLook(rawValue: companionStore.profile?.appearanceID ?? "") ?? .boo }
    private var outfit: HolidayOutfit { companionStore.profile?.outfit ?? .none }
    private var results: [CompanionLook] {
        CompanionLook.allCases.filter { (group == nil || $0.group == group) && $0.matches(query) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Companion").font(.largeTitle.bold())
            HStack(alignment: .top, spacing: 20) {
                ScrollView { chosen }.scrollIndicators(.never).frame(width: 184)
                gallery
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .onAppear { name = companionStore.profile?.name ?? "BOO" }
    }

    private var chosen: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(spacing: 10) {
                CompanionView(size: 96).padding(.top, 48)
                Text(look.title).font(.headline)
            }
            .frame(maxWidth: .infinity).padding(.bottom, 14)
            .background(RoundedRectangle(cornerRadius: 12).fill(look.color.opacity(0.16)))

            HStack(spacing: 6) {
                TextField("Name", text: $name).textFieldStyle(.roundedBorder).onSubmit { companionStore.setName(name) }
                Button("Save") { companionStore.setName(name) }.disabled(name == companionStore.profile?.name)
            }

            Text("Outfit").font(.headline)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), spacing: 6) {
                ForEach(HolidayOutfit.allCases, id: \.self) { o in
                    CompanionTile(look: look, outfit: o, title: o.title, size: 32, headroom: 16, selected: outfit == o) {
                        companionStore.setOutfit(o)
                    }
                }
            }

            Toggle("Automatic holiday outfits", isOn: $preferences.holidayOutfits)
                .onChange(of: preferences.holidayOutfits) { _, on in
                    companionStore.applyHolidayOutfitIfNeeded(preferencesHolidayEnabled: on)
                }
            Stepper("Hunger quiet cooldown \(preferences.hungerCooldownMinutes) min", value: $preferences.hungerCooldownMinutes, in: 5...180)
        }
        .font(.callout)
    }

    private var gallery: some View {
        let results = results
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Search \(CompanionLook.allCases.count) companions", text: $query).textFieldStyle(.plain)
                if !query.isEmpty {
                    Button { query = "" } label: { Image(systemName: "xmark.circle.fill") }
                        .buttonStyle(.plain).foregroundStyle(.secondary).accessibilityLabel("Clear search")
                }
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.06)))

            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    chip("All", nil)
                    ForEach(CompanionLook.groups, id: \.self) { chip($0, $0) }
                }
            }
            .scrollIndicators(.never)

            if results.isEmpty {
                ContentUnavailableView.search(text: query).frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 8)], spacing: 8) {
                        ForEach(results) { l in
                            CompanionTile(look: l, title: l.title, size: 48, selected: look == l) { companionStore.setAppearance(l.rawValue) }
                        }
                    }
                }
                .id(group) // a new set starts at its top
            }
        }
    }

    private func chip(_ title: String, _ value: String?) -> some View {
        Button { group = value } label: {
            Text(title).font(.callout.weight(group == value ? .semibold : .regular))
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(Capsule().fill(group == value ? Color.accentColor.opacity(0.22) : Color.primary.opacity(0.05)))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(group == value ? .isSelected : [])
    }
}

private struct CompanionTile: View {
    let look: CompanionLook
    var outfit: HolidayOutfit = .none
    let title: String
    let size: CGFloat
    /// Room above the head for hats.
    var headroom: CGFloat = 0
    let selected: Bool
    let action: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                // Still until pointed at, so a full grid costs nothing to keep open.
                CompanionFace(look: look, size: size, outfit: outfit, blinks: false, excited: hovering).padding(.top, headroom)
                Text(title).font(.caption.weight(selected ? .bold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity).padding(.horizontal, 4).padding(.vertical, 8)
            .background(RoundedRectangle(cornerRadius: 10).fill(Color.primary.opacity(selected ? 0.1 : hovering ? 0.08 : 0.04)))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.accentColor, lineWidth: selected ? 2 : 0))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .help(title)
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
