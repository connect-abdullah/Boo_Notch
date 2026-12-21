import SwiftUI
import AppKit

/// Every companion you can pick: the original BOOs, then the pixel companions.
enum CompanionLook: Identifiable, Hashable, Sendable {
    case original(BooColor), pixel(PixelCompanion)
    static let boo = CompanionLook.original(.boo)
    static let allCases = BooColor.allCases.map(CompanionLook.original) + PixelArt.companions.map(CompanionLook.pixel)
    /// Filter chips, in order.
    static let groups = allCases.reduce(into: [String]()) { if !$0.contains($1.group) { $0.append($1.group) } }

    /// The saved `appearanceID`. Pixel ids are prefixed because both sets have a "ghost" and a "pumpkin".
    init?(rawValue: String) {
        if rawValue.hasPrefix("pixel:") {
            guard let c = PixelArt.byID[String(rawValue.dropFirst(6))] else { return nil }
            self = .pixel(c)
        } else {
            guard let c = BooColor(rawValue: rawValue) else { return nil }
            self = .original(c)
        }
    }

    var rawValue: String {
        switch self {
        case .original(let c): return c.rawValue
        case .pixel(let c): return "pixel:" + c.id
        }
    }
    var id: String { rawValue }
    var title: String {
        switch self {
        case .original(let c): return c.title
        case .pixel(let c): return c.title
        }
    }
    var group: String {
        switch self {
        case .original: return "BOO"
        case .pixel(let c): return c.group
        }
    }
    var color: Color {
        switch self {
        case .original(let c): return c.color
        case .pixel(let c): return Color(red: Double(c.color >> 16 & 255) / 255, green: Double(c.color >> 8 & 255) / 255, blue: Double(c.color & 255) / 255)
        }
    }

    /// True when every word typed appears in the name, set or search tags.
    func matches(_ query: String) -> Bool {
        var text = title + " " + group
        switch self {
        case .original(let c): text += c.isHalloween ? " original halloween" : " original"
        case .pixel(let c): text += " " + c.tags
        }
        return query.split(separator: " ").allSatisfy { text.localizedCaseInsensitiveContains($0) }
    }
}

/// The original BOO body in several palettes, plus Halloween pumpkin BOOs.
enum BooColor: String, CaseIterable, Identifiable {
    case boo = "default", mint, amber, rose, sky
    case pumpkin, witch, slime, ghost, crimson, midnight
    var id: String { rawValue }
    var isHalloween: Bool { [.pumpkin, .witch, .slime, .ghost, .crimson, .midnight].contains(self) }
    var title: String {
        switch self {
        case .boo: return "Lavender"
        case .mint: return "Mint"
        case .amber: return "Amber"
        case .rose: return "Rose"
        case .sky: return "Sky"
        case .pumpkin: return "Pumpkin"
        case .witch: return "Witch Purple"
        case .slime: return "Slime"
        case .ghost: return "Ghost"
        case .crimson: return "Blood Moon"
        case .midnight: return "Midnight"
        }
    }
    var color: Color {
        switch self {
        case .boo: return Color(red: 0.55, green: 0.5, blue: 0.78)
        case .mint: return Color(red: 0.45, green: 0.78, blue: 0.64)
        case .amber: return Color(red: 0.93, green: 0.69, blue: 0.30)
        case .rose: return Color(red: 0.94, green: 0.60, blue: 0.68)
        case .sky: return Color(red: 0.40, green: 0.64, blue: 0.90)
        case .pumpkin: return Color(red: 0.97, green: 0.52, blue: 0.13)
        case .witch: return Color(red: 0.47, green: 0.27, blue: 0.70)
        case .slime: return Color(red: 0.45, green: 0.78, blue: 0.22)
        case .ghost: return Color(red: 0.90, green: 0.92, blue: 0.97)
        case .crimson: return Color(red: 0.70, green: 0.12, blue: 0.20)
        case .midnight: return Color(red: 0.17, green: 0.16, blue: 0.34)
        }
    }
    /// Face colour: dark on light bodies, glowing on dark ones.
    var faceInk: Color {
        switch self {
        case .witch, .crimson, .midnight: return Color(red: 1, green: 0.82, blue: 0.35)
        default: return Color.black.opacity(0.75)
        }
    }
}

/// Pure drawing of a companion (no environment), so galleries can preview every look and costume.
/// Redraws only for the three frames of a blink (every 3.8 s) instead of 30 times a second.
private struct BlinkSchedule: TimelineSchedule {
    func entries(from start: Date, mode: Mode) -> AnyIterator<Date> {
        let period = 3.8, ref = start.timeIntervalSinceReferenceDate
        var cycle = (ref / period).rounded(.down), step = 0, first = true
        return AnyIterator {
            if first { first = false; return start }
            while true {
                let t = cycle * period + Double(step) * 0.08
                step += 1
                if step > 2 { step = 0; cycle += 1 }
                if t > ref { return Date(timeIntervalSinceReferenceDate: t) }
            }
        }
    }
}

struct CompanionFace: View {
    var look: CompanionLook
    var size: CGFloat
    var mouthColor: Color = Color.black.opacity(0.55)
    var outfit: HolidayOutfit = .none
    /// Off for exported images so a frame is never captured mid-blink.
    var blinks = true
    /// Pixel companions play their hover move.
    var excited = false

    var body: some View {
        switch look {
        case .original(let c): BooFace(look: c, size: size, mouthColor: mouthColor, outfit: outfit, blinks: blinks)
        case .pixel(let c): PixelFace(companion: c, size: size, outfit: outfit, animates: blinks, excited: excited)
        }
    }
}

private struct BooFace: View {
    let look: BooColor
    let size: CGFloat
    let mouthColor: Color
    let outfit: HolidayOutfit
    let blinks: Bool

    var body: some View {
        if blinks {
            TimelineView(BlinkSchedule()) { ctx in
                face(blink: Self.blink(at: ctx.date))
            }
        } else {
            face(blink: 1)
        }
    }

    /// Eye openness 1…0.1…1 over 0.16 s, every 3.8 s.
    private static func blink(at date: Date) -> CGFloat {
        let t = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3.8)
        return t < 0.16 ? max(0.1, abs(t - 0.08) / 0.08) : 1
    }

    private func face(blink: CGFloat) -> some View {
        let base = look.color
        let ink = look.isHalloween ? look.faceInk : Color.black.opacity(0.75)
        return ZStack {
            if look.isHalloween && outfit == .none {
                RoundedRectangle(cornerRadius: size * 0.04).fill(Color(red: 0.36, green: 0.25, blue: 0.12))
                    .frame(width: size * 0.1, height: size * 0.14).offset(x: size * 0.02, y: -size * 0.54)
            }
            RoundedRectangle(cornerRadius: size * 0.2, style: .continuous)
                .fill(LinearGradient(colors: [base.mix(with: .white, 0.28), base, base.mix(with: .black, 0.14)], startPoint: .top, endPoint: .bottom))
                .overlay(RoundedRectangle(cornerRadius: size * 0.2, style: .continuous).strokeBorder(Color.white.opacity(0.35), lineWidth: max(0.5, size * 0.02)))
                .shadow(color: base.opacity(0.45), radius: size * 0.08, y: size * 0.04)
            if look.isHalloween {
                HStack(spacing: size * 0.3) {
                    Capsule().fill(Color.black.opacity(0.1)).frame(width: size * 0.025, height: size * 0.7)
                    Capsule().fill(Color.black.opacity(0.1)).frame(width: size * 0.025, height: size * 0.7)
                }
                VStack(spacing: size * 0.07) {
                    HStack(spacing: size * 0.2) {
                        Tri().fill(ink).frame(width: size * 0.17, height: size * 0.16).scaleEffect(y: blink)
                        Tri().fill(ink).frame(width: size * 0.17, height: size * 0.16).scaleEffect(y: blink)
                    }
                    Zig().stroke(ink, style: StrokeStyle(lineWidth: max(1, size * 0.04), lineCap: .round, lineJoin: .round))
                        .frame(width: size * 0.4, height: size * 0.1)
                }
                .shadow(color: look.faceInk.opacity(0.5), radius: size * 0.03)
            } else {
                VStack(spacing: size * 0.08) {
                    HStack(spacing: size * 0.22) {
                        Capsule().fill(ink).frame(width: size * 0.12, height: size * 0.14).scaleEffect(y: blink)
                        Capsule().fill(ink).frame(width: size * 0.12, height: size * 0.14).scaleEffect(y: blink)
                    }
                    Capsule().fill(mouthColor).frame(width: size * 0.28, height: size * 0.08)
                }
            }
            CostumeView(outfit: outfit, size: size)
        }
        .frame(width: size, height: size)
    }
}

private struct Zig: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        let n = 6
        for i in 0...n {
            let pt = CGPoint(x: r.minX + r.width * CGFloat(i) / CGFloat(n), y: i % 2 == 0 ? r.minY : r.maxY)
            if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
        }
        return p
    }
}

/// Vector costumes drawn on top of the body, sized relative to it.
struct CostumeView: View {
    var outfit: HolidayOutfit
    var size: CGFloat

    var body: some View {
        let u = size
        switch outfit {
        case .none: EmptyView()
        case .halloween:
            ZStack {
                Capsule().fill(Color(red: 0.2, green: 0.1, blue: 0.3)).frame(width: u * 0.8, height: u * 0.1).offset(y: -u * 0.46)
                Tri().fill(Color(red: 0.25, green: 0.12, blue: 0.38)).frame(width: u * 0.46, height: u * 0.42).offset(y: -u * 0.66)
                Rectangle().fill(Color.orange).frame(width: u * 0.34, height: u * 0.06).offset(y: -u * 0.5)
            }
        case .winter:
            ZStack {
                Capsule().fill(Color(red: 0.8, green: 0.2, blue: 0.25)).frame(width: u * 0.74, height: u * 0.3).offset(y: -u * 0.42)
                Circle().fill(Color.white).frame(width: u * 0.16).offset(y: -u * 0.6)
                Capsule().fill(Color.white.opacity(0.9)).frame(width: u * 0.8, height: u * 0.1).offset(y: -u * 0.3)
            }
        case .newYear:
            ZStack {
                Tri().fill(Color(red: 0.95, green: 0.78, blue: 0.25)).frame(width: u * 0.34, height: u * 0.5).offset(y: -u * 0.64).rotationEffect(.degrees(10))
                Circle().fill(Color.pink).frame(width: u * 0.1).offset(x: u * 0.08, y: -u * 0.92)
            }
        case .eid:
            Image(systemName: "moon.stars.fill").font(.system(size: u * 0.4)).foregroundStyle(Color(red: 0.98, green: 0.85, blue: 0.35)).offset(y: -u * 0.62)
        case .crown:
            Crown().fill(Color(red: 0.97, green: 0.8, blue: 0.2)).frame(width: u * 0.52, height: u * 0.3).offset(y: -u * 0.58)
        case .shades:
            HStack(spacing: u * 0.04) {
                RoundedRectangle(cornerRadius: u * 0.05).fill(Color.black).frame(width: u * 0.3, height: u * 0.2)
                RoundedRectangle(cornerRadius: u * 0.05).fill(Color.black).frame(width: u * 0.3, height: u * 0.2)
            }.offset(y: -u * 0.02)
        case .bow:
            HStack(spacing: 0) {
                Tri().fill(Color(red: 0.95, green: 0.35, blue: 0.5)).frame(width: u * 0.2, height: u * 0.2).rotationEffect(.degrees(90))
                Tri().fill(Color(red: 0.95, green: 0.35, blue: 0.5)).frame(width: u * 0.2, height: u * 0.2).rotationEffect(.degrees(-90))
            }.offset(x: u * 0.3, y: -u * 0.5)
        }
    }
}

private struct Tri: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.midX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

private struct Crown: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY))
        p.addLine(to: CGPoint(x: r.width * 0.3, y: r.height * 0.5))
        p.addLine(to: CGPoint(x: r.midX, y: r.minY))
        p.addLine(to: CGPoint(x: r.width * 0.7, y: r.height * 0.5))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

struct CompanionView: View {
    @EnvironmentObject var companionStore: CompanionStore
    var size: CGFloat = 32
    /// Off in the closed notch: it sits on screen all day, and a blink there kept the renderer waking every few seconds.
    var blinks = true
    @State private var hovering = false

    private var look: CompanionLook { CompanionLook(rawValue: companionStore.profile?.appearanceID ?? "") ?? .boo }

    var body: some View {
        ZStack {
            CompanionFace(look: look, size: size, mouthColor: mouthColor, outfit: companionStore.profile?.outfit ?? .none, blinks: blinks, excited: hovering)
                .saturation(restful ? 0.65 : 1)
        }
        .onHover { hovering = $0 && blinks }
        .help(moodHelp)
    }

    /// Mood never repaints the body (that hid the chosen colour); resting just mutes it.
    private var restful: Bool {
        let m = companionStore.profile?.mood
        return m == .resting || m == .timedBreak
    }

    private var mouthColor: Color {
        companionStore.profile?.mood == .hungry ? BOOTheme.warning : Color.black.opacity(0.55)
    }

    private var moodHelp: String {
        companionStore.profile?.mood.rawValue.uppercased() ?? "IDLE"
    }
}

extension HolidayOutfit {
    var title: String {
        switch self {
        case .none: return "None"
        case .halloween: return "Witch"
        case .winter: return "Beanie"
        case .newYear: return "Party"
        case .eid: return "Eid"
        case .crown: return "Crown"
        case .shades: return "Shades"
        case .bow: return "Bow"
        }
    }
}

extension Color {
    /// Blend toward another colour in sRGB.
    func mix(with other: Color, _ t: Double) -> Color {
        let a = NSColor(self).usingColorSpace(.sRGB) ?? .gray
        let b = NSColor(other).usingColorSpace(.sRGB) ?? .gray
        return Color(red: a.redComponent + (b.redComponent - a.redComponent) * t,
                     green: a.greenComponent + (b.greenComponent - a.greenComponent) * t,
                     blue: a.blueComponent + (b.blueComponent - a.blueComponent) * t)
    }
}
