import SwiftUI
import ImageIO

/// One animated 16×16 companion from Pixel It Up; data built by scripts/build_companions.mjs.
struct PixelCompanion: Decodable, Identifiable, Hashable, Sendable {
    /// `[tile, milliseconds]` pairs, played in a loop.
    typealias Steps = [[Int]]
    let id, title, group, tags: String
    let color, tile: Int
    let idle, hover: Steps?
    /// Head centre column, head top row and eye row, so outfits land on the head.
    let x, top, eye: Int

    /// What it does on its own: its blink, or its hover move with a rest in between when it has no blink.
    var ambient: Steps { idle ?? hover.map { $0 + [[tile, 3000]] } ?? [] }
}

enum PixelArt {
    struct Outfit: Decodable, Sendable { let tile, rows: Int }
    private struct Index: Decodable { let outfits: [String: Outfit]; let companions: [PixelCompanion] }

    private static let index: Index = {
        guard let url = Bundle.main.url(forResource: "Companions", withExtension: "json"),
              let index = try? JSONDecoder().decode(Index.self, from: Data(contentsOf: url)) else {
            assertionFailure("Companions.json is missing or unreadable")
            return Index(outfits: [:], companions: [])
        }
        return index
    }()
    static let companions = index.companions
    static let byID = Dictionary(uniqueKeysWithValues: companions.map { ($0.id, $0) })
    static func outfit(_ o: HolidayOutfit) -> Outfit? { index.outfits[o.rawValue] }

    private static let atlas: CGImage? = Bundle.main.url(forResource: "Companions", withExtension: "png")
        .flatMap { CGImageSourceCreateWithURL($0 as CFURL, nil) }
        .flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }

    static func tile(_ i: Int) -> CGImage? {
        guard let atlas else { return nil }
        let perRow = atlas.width / 16
        return atlas.cropping(to: CGRect(x: i % perRow * 16, y: i / perRow * 16, width: 16, height: 16))
    }
}

/// Redraws only when the drawing changes, not on a fixed clock.
struct StepSchedule: TimelineSchedule {
    let steps: PixelCompanion.Steps

    func entries(from start: Date, mode: Mode) -> AnyIterator<Date> {
        let period = Self.period(steps), ref = start.timeIntervalSinceReferenceDate
        var loop = (ref / period).rounded(.down) * period, offset = 0.0, i = 0, first = true
        return AnyIterator {
            if first { first = false; return start }
            while true {
                offset += Double(steps[i][1]) / 1000
                i += 1
                if i == steps.count { i = 0; offset = 0; loop += period }
                if loop + offset > ref { return Date(timeIntervalSinceReferenceDate: loop + offset) }
            }
        }
    }

    static func period(_ steps: PixelCompanion.Steps) -> Double { Double(steps.reduce(0) { $0 + $1[1] }) / 1000 }

    static func tile(_ steps: PixelCompanion.Steps, at date: Date) -> Int {
        // 1 ms ahead: a redraw scheduled exactly on a step must not round back to the previous one.
        var t = (date.timeIntervalSinceReferenceDate + 0.001).truncatingRemainder(dividingBy: period(steps)) * 1000
        for step in steps {
            t -= Double(step[1])
            if t < 0 { return step[0] }
        }
        return steps[0][0]
    }
}

struct PixelFace: View {
    let companion: PixelCompanion
    let size: CGFloat
    var outfit: HolidayOutfit = .none
    var animates = true
    var excited = false
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var steps: PixelCompanion.Steps {
        if reduceMotion { return [] }
        if excited, let hover = companion.hover { return hover }
        return animates ? companion.ambient : []
    }

    var body: some View {
        // Whole screen pixels per sprite pixel, or the art looks uneven.
        let cell = max(1, (size * displayScale / 16).rounded(.down)) / displayScale
        ZStack {
            if steps.isEmpty {
                sprite(companion.tile, cell)
            } else {
                TimelineView(StepSchedule(steps: steps)) { ctx in
                    sprite(StepSchedule.tile(steps, at: ctx.date), cell)
                }
            }
            if let worn = PixelArt.outfit(outfit) {
                sprite(worn.tile, cell).offset(x: CGFloat(companion.x - 8) * cell, y: CGFloat(outfitRow(worn)) * cell)
            }
        }
        .frame(width: size, height: size)
    }

    /// Where the outfit's own top row goes: shades over the eyes, the rest sitting on the head.
    private func outfitRow(_ worn: PixelArt.Outfit) -> Int {
        outfit == .shades ? companion.eye - 1 : companion.top - worn.rows + (outfit == .bow ? 3 : 2)
    }

    @ViewBuilder private func sprite(_ tile: Int, _ cell: CGFloat) -> some View {
        if let image = PixelArt.tile(tile) {
            Image(decorative: image, scale: 1).resizable().interpolation(.none).frame(width: 16 * cell, height: 16 * cell)
        }
    }
}
