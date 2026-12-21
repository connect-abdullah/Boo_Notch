import AppKit
import SwiftUI
import Combine

/// Drives the SwiftUI side of the expand/collapse animation.
@MainActor
final class NotchState: ObservableObject {
    /// Visual target (cross-fades the pill and the expanded card).
    @Published var expanded = false
    /// Expanded card stays in the tree until the collapse animation finishes.
    @Published var contentMounted = false
    var fadeDuration: Double = 0.2
    var expandedSize = CGSize(width: BOOTheme.expandedWidth, height: BOOTheme.expandedHeight)
    /// Width of the capsule to the right of the notch pill (notch Macs). The pill itself takes whatever the window gives it,
    /// so the layout always matches the window frame mid-animation instead of jumping to the final size.
    @Published var capsuleWidth: CGFloat = 0
    /// Notch Mac with the side pill turned off: the closed notch shows nothing but itself (music still appears).
    @Published var notchOnly = false
}

/// What the closed notch currently shows; supplied by the container, which owns the timer, meeting and music state.
struct CollapsedSpec {
    var music = false
    /// Width of the capsule beside the hardware notch; 0 when there is none (non-notch Macs keep everything in the pill).
    var capsuleWidth: CGFloat = 0
}

@MainActor
final class NotchWindowController: NSObject {
    private let screenGeometry: ScreenGeometryProvider
    private let preferences: AppPreferences
    private let screenCapturePrivacy: ScreenCapturePrivacyManager
    private var panel: NSPanel?
    private var hosting: NSHostingView<AnyView>?
    /// Holds the SwiftUI view; its layer carries the reveal mask.
    private var container: NSView?
    private(set) var isExpanded = false
    let state = NotchState()
    private var displayObserver: NSObjectProtocol?
    private var expandTask: Task<Void, Never>?
    private var watchTask: Task<Void, Never>?
    private var trackingArea: NSTrackingArea?

    /// After a collapse, stay collapsed until the pointer has left the pill (prevents bounce-open).
    private var hoverArmed = true
    private var isAnimating = false
    /// Pointer has been inside the open notch at least once, so leaving it may collapse it.
    private var pointerHasEntered = false

    var panelWindow: NSPanel? { panel }
    var collapsedSpec: () -> CollapsedSpec = { CollapsedSpec() }
    /// Set while the pointer is on the music pill's play/pause button, so reaching for it doesn't open the notch.
    var suppressHoverExpand = false
    private let capsuleGap: CGFloat = 6
    /// Identifies the newest window animation; a superseded animation's completion must not touch state.
    private var animationToken = 0
    /// A layout refresh arrived mid-animation; apply it when the animation ends.
    private var refreshPending = false
    /// Last closed-notch frame, so the pointer poll never recomputes geometry or text metrics.
    private var collapsedFrameCache: NSRect?
    private var widthObserver: AnyCancellable?
    private var dragMonitor: Any?
    /// Where the mouse button last went down, and the drag pasteboard's version at that moment.
    private var press = (point: NSPoint.zero, dragVersion: 0)

    /// The closed notch's frame: the pill centred on the notch, extended to the right by the capsule when there is one.
    private func collapsedRect() -> NSRect {
        let spec = collapsedSpec()
        let geo = screenGeometry.primaryGeometry(followActive: preferences.followActiveDisplay)
        let pill: CGFloat
        if spec.music { pill = geo.hasNotch ? geo.notchWidth + preferences.notchPillExtra : preferences.plainPillWidth }
        else { pill = geo.hasNotch ? geo.notchWidth + preferences.notchPlainExtra : preferences.plainNotchWidth } // a capsule, if any, is added to the right below
        var frame = screenGeometry.collapsedFrame(followActive: preferences.followActiveDisplay, contentWidth: pill)
        let capsule = max(0, spec.capsuleWidth)
        if state.capsuleWidth != capsule { state.capsuleWidth = capsule }
        let notchOnly = geo.hasNotch && !preferences.showNotchCapsule
        if state.notchOnly != notchOnly { state.notchOnly = notchOnly }
        if spec.capsuleWidth > 0 { frame.size.width += capsuleGap + spec.capsuleWidth }
        collapsedFrameCache = frame
        return frame
    }

    private func openForFileDrag() {
        guard !isExpanded, !isAnimating, preferences.isOn(.files), panel != nil else { return }
        // This runs for every drag event in every app (window moves, text selection): cheap geometry first, and the
        // pasteboard (a round trip to the pasteboard server) only once the pointer is actually near the notch.
        let p = NSEvent.mouseLocation
        let c = collapsedFrameCache ?? collapsedRect()
        guard abs(p.x - c.midX) < c.width / 2 + 70,
              let screen = NSScreen.screens.first(where: { $0.frame.contains(p) }), p.y > screen.frame.maxY - 90,
              Self.isNearing(c, from: press.point, to: p),
              case let drag = NSPasteboard(name: .drag),
              // macOS never empties this pasteboard: without a new version it still holds the last file ever dragged,
              // and a click that slipped by a pixel looked like a file drag.
              drag.changeCount != press.dragVersion,
              drag.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) else { return }
        UserDefaults.standard.set("files", forKey: "boo.notchTab")
        showExpanded(fromHover: true)
    }

    /// True once the pointer has come clearly closer to the pill than where the button went down.
    static func isNearing(_ pill: NSRect, from start: NSPoint, to now: NSPoint) -> Bool {
        func distance(_ p: NSPoint) -> CGFloat {
            hypot(max(pill.minX - p.x, 0, p.x - pill.maxX), max(pill.minY - p.y, 0, p.y - pill.maxY))
        }
        return distance(start) - distance(now) >= 24
    }

    /// Re-fits the closed notch when what it shows changes (music starts, a timer runs, a meeting appears).
    func refreshCollapsedLayout() {
        guard let panel, !isExpanded else { return }
        if isAnimating { refreshPending = true; return } // never fight an expand/collapse; re-fit when it ends
        let frame = collapsedRect()
        guard panel.frame != frame else { return }
        // Grow/shrink smoothly so the pill slides out of / back behind the notch as music starts and stops.
        guard !preferences.reduceMotion, panel.isVisible else { panel.setFrame(frame, display: true); return }
        animate(to: frame, duration: 0.28, curve: CAMediaTimingFunction(controlPoints: 0.32, 0.0, 0.18, 1.0)) { [weak self] in
            self?.isAnimating = false
            self?.finishAnimation()
        }
    }

    /// Applies a layout change that arrived while a window animation was running.
    private func finishAnimation() {
        guard refreshPending else { return }
        refreshPending = false
        refreshCollapsedLayout()
    }

    init(
        screenGeometry: ScreenGeometryProvider,
        preferences: AppPreferences,
        screenCapturePrivacy: ScreenCapturePrivacyManager
    ) {
        self.screenGeometry = screenGeometry
        self.preferences = preferences
        self.screenCapturePrivacy = screenCapturePrivacy
        super.init()
        displayObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.reposition() }
        }
        // macOS opens Mission Control when a drag touches the top screen edge, which is where the pill sits. Open the
        // Files tab while the drag is still a little below the edge, so the drop lands in the card instead.
        dragMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged]) { [weak self] event in
            let pressed = event.type == .leftMouseDown
            MainActor.assumeIsolated { // global monitors call back on the main thread
                if pressed { self?.press = (NSEvent.mouseLocation, NSPasteboard(name: .drag).changeCount) } else { self?.openForFileDrag() }
            }
        }
        // Width sliders in Settings take effect live.
        widthObserver = preferences.objectWillChange
            .sink { [weak self] _ in DispatchQueue.main.async { self?.refreshCollapsedLayout() } } // no-op unless the frame changed
    }

    func attach(rootView: AnyView) {
        if panel == nil {
            // No .nonactivatingPanel: AppKit ignores toggling it after creation, which left the
            // expanded panel unable to receive keystrokes. A normal panel becomes key on click.
            let panel = KeyablePanel(
                contentRect: collapsedRect(),
                styleMask: [.borderless],
                backing: .buffered,
                defer: false
            )
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = false
            panel.level = .statusBar
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
            panel.isMovableByWindowBackground = false
            panel.hidesOnDeactivate = false
            panel.becomesKeyOnlyIfNeeded = true
            panel.acceptsMouseMovedEvents = true
            panel.ignoresMouseEvents = false
            self.panel = panel
        }
        let host = NSHostingView(rootView: rootView)
        host.sizingOptions = [] // the window animates its own size; never let content pin it
        let box = MaskContainer(frame: panel!.contentView!.bounds)
        box.wantsLayer = true
        host.frame = box.bounds
        host.autoresizingMask = [.width, .height]
        box.addSubview(host)
        panel?.contentView = box
        container = box
        hosting = host
        installHoverTracking()
        applySharingPolicy()
        startFullScreenWatch()
    }

    private var fullScreenTimer: Timer?
    private var steppedAside = false

    /// Hides the notch while another app covers the whole screen (a movie, F11 browser).
    /// Space and app-switch events trigger a check; a slow timer catches full screen that makes no new Space.
    private func startFullScreenWatch() {
        guard fullScreenTimer == nil else { return }
        let check: @Sendable () -> Void = { [weak self] in
            MainActor.assumeIsolated {
                guard let self, let panel = self.panel else { return }
                let covered = Self.otherAppCovers(panel.screen ?? NSScreen.main)
                if covered != self.steppedAside {
                    self.steppedAside = covered
                    self.stepAsideForFullScreen(covered)
                }
            }
        }
        let nc = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.activeSpaceDidChangeNotification, NSWorkspace.didActivateApplicationNotification] {
            nc.addObserver(forName: name, object: nil, queue: .main) { _ in
                // The full-screen animation is still running when the event fires, so re-check as it settles.
                for delay in [0.0, 0.3, 0.7, 1.2] {
                    DispatchQueue.main.asyncAfter(deadline: .now() + delay) { check() }
                }
            }
        }
        fullScreenTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { _ in check() }
    }

    private static func otherAppCovers(_ screen: NSScreen?) -> Bool {
        guard let screen, let primary = NSScreen.screens.first,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
        else { return false }
        // CG window space has a top-left origin on the primary display.
        let f = screen.frame
        let target = CGRect(x: f.minX, y: primary.frame.height - f.maxY, width: f.width, height: f.height)
        let me = ProcessInfo.processInfo.processIdentifier
        return list.contains { w in
            guard (w[kCGWindowLayer as String] as? Int) == 0,
                  (w[kCGWindowOwnerPID as String] as? Int32) != me,
                  let b = w[kCGWindowBounds as String] as? NSDictionary,
                  let r = CGRect(dictionaryRepresentation: b)
            else { return false }
            return r.insetBy(dx: -2, dy: -2).contains(target)
        }
    }

    private func installHoverTracking() {
        guard let content = panel?.contentView else { return }
        if let trackingArea { content.removeTrackingArea(trackingArea) }
        let area = NSTrackingArea(
            rect: .zero,
            options: [.activeAlways, .mouseEnteredAndExited, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        content.addTrackingArea(area)
        trackingArea = area
    }

    // MARK: hover

    @objc func mouseEntered(_ event: NSEvent) {
        guard preferences.openOnHover, !isExpanded, hoverArmed, !isAnimating, !suppressHoverExpand else { return }
        expandTask?.cancel()
        let delayMs = max(40, preferences.hoverDelayMs)
        expandTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: UInt64(delayMs) * 1_000_000)
            guard !Task.isCancelled, preferences.openOnHover, hoverArmed, !isExpanded, !isAnimating, !suppressHoverExpand,
                  pointerInsidePanel() else { return }
            showExpanded(fromHover: true)
        }
    }

    @objc func mouseExited(_ event: NSEvent) {
        expandTask?.cancel()
        expandTask = nil
        // Left the collapsed pill: allow the next hover to expand. (Collapsing is handled by `watchPointer`.)
        if !isExpanded, !isAnimating { hoverArmed = true }
    }

    /// While open, one loop owns the collapse decision. Polling the pointer against a single
    /// region (card + notch strip, with slack) avoids per-view enter/exit events fighting each other.
    private func watchPointer() {
        watchTask?.cancel()
        watchTask = Task { @MainActor in
            var outsideSince: Date?
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 100_000_000)
                // A save panel opened from the card would otherwise count as "pointer left" and collapse the notch.
                guard isExpanded, !isAnimating, !NSApp.windows.contains(where: { $0 is NSSavePanel && $0.isVisible }) else { outsideSince = nil; continue }
                if pointerInHoverRegion() {
                    pointerHasEntered = true
                    outsideSince = nil
                    continue
                }
                guard pointerHasEntered, preferences.openOnHover else { continue }
                if outsideSince == nil { outsideSince = Date() }
                let grace = 0.12 // just enough to ride out edge jitter
                if Date().timeIntervalSince(outsideSince!) >= grace, !isEditingText() {
                    hoverArmed = false
                    showCollapsed(fromHover: true)
                }
            }
        }
    }

    private func pointerInsidePanel() -> Bool {
        guard let panel else { return false }
        return NSMouseInRect(NSEvent.mouseLocation, panel.frame, false)
    }

    private func pointerInHoverRegion() -> Bool {
        guard let panel else { return false }
        let p = NSEvent.mouseLocation
        let card = panel.frame.insetBy(dx: -10, dy: -10)
        let strip = (collapsedFrameCache ?? panel.frame)
            .insetBy(dx: -10, dy: -10)
        // Bridge between the notch strip and the card so crossing the gap never counts as leaving.
        let bridge = NSRect(x: strip.minX, y: card.maxY - 1, width: strip.width, height: max(0, strip.minY - card.maxY + 2))
        return NSMouseInRect(p, card, false) || NSMouseInRect(p, strip, false) || NSMouseInRect(p, bridge, false)
    }

    /// True only while the user is actually typing in this panel.
    private func isEditingText() -> Bool {
        guard let panel, panel.isKeyWindow, let responder = panel.firstResponder else { return false }
        return responder is NSText
    }

    // MARK: expand / collapse

    private func animate(to frame: NSRect, duration: TimeInterval, curve: CAMediaTimingFunction, completion: @escaping @MainActor () -> Void) {
        guard let panel else { return }
        isAnimating = true
        animationToken += 1
        let token = animationToken
        if duration <= 0.02 {
            panel.setFrame(frame, display: true)
            isAnimating = false
            completion()
            return
        }
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = duration
            ctx.timingFunction = curve
            ctx.allowsImplicitAnimation = true
            panel.animator().setFrame(frame, display: true)
        } completionHandler: { [weak self] in
            // A newer expand/collapse replaced this animation: its completion would clear `isAnimating` too early.
            Task { @MainActor in if self?.animationToken == token { completion() } }
        }
    }

    // MARK: reveal mask
    //
    // Opening and closing never resize the window frame frame-by-frame (that re-lays-out the content on the main
    // thread every step, which is what stuttered). The window jumps once to a frame that holds both shapes, and a
    // Core Animation mask on its layer grows from the pill to the card on the render server, where main-thread work
    // cannot drop frames. Content is anchored to the window's bottom edge, so changing the window's height never
    // moves it.

    private let maskLayer: CAShapeLayer = {
        let l = CAShapeLayer()
        l.fillColor = NSColor.black.cgColor
        return l
    }()

    /// A rounded notch shape with the same element structure for any radii, so Core Animation can interpolate two of them.
    private func notchPath(_ r: CGRect, top: CGFloat, bottom: CGFloat) -> CGPath {
        let k: CGFloat = 0.5523
        let t = min(top, r.width / 2, r.height / 2), b = min(bottom, r.width / 2, r.height / 2)
        let (x0, x1, y0, y1) = (r.minX, r.maxX, r.minY, r.maxY)
        let p = CGMutablePath()
        p.move(to: CGPoint(x: x0 + b, y: y0))
        p.addLine(to: CGPoint(x: x1 - b, y: y0))
        p.addCurve(to: CGPoint(x: x1, y: y0 + b), control1: CGPoint(x: x1 - b + k * b, y: y0), control2: CGPoint(x: x1, y: y0 + b - k * b))
        p.addLine(to: CGPoint(x: x1, y: y1 - t))
        p.addCurve(to: CGPoint(x: x1 - t, y: y1), control1: CGPoint(x: x1, y: y1 - t + k * t), control2: CGPoint(x: x1 - t + k * t, y: y1))
        p.addLine(to: CGPoint(x: x0 + t, y: y1))
        p.addCurve(to: CGPoint(x: x0, y: y1 - t), control1: CGPoint(x: x0 + t - k * t, y: y1), control2: CGPoint(x: x0, y: y1 - t + k * t))
        p.addLine(to: CGPoint(x: x0, y: y0 + b))
        p.addCurve(to: CGPoint(x: x0 + b, y: y0), control1: CGPoint(x: x0, y: y0 + b - k * b), control2: CGPoint(x: x0 + b - k * b, y: y0))
        p.closeSubpath()
        return p
    }

    /// `frame` in the coordinates of a window whose frame is `window`.
    private func inWindow(_ frame: NSRect, _ window: NSRect) -> CGRect {
        CGRect(x: frame.minX - window.minX, y: frame.minY - window.minY, width: frame.width, height: frame.height)
    }

    private func expandedPath(_ e: NSRect, _ u: NSRect) -> CGPath { notchPath(inWindow(e, u), top: BOOTheme.panelCorner, bottom: BOOTheme.panelCorner) }
    private func collapsedPath(_ c: NSRect, _ u: NSRect) -> CGPath { notchPath(inWindow(c, u), top: 0, bottom: BOOTheme.panelCorner) }

    /// Starts the mask at `path` if it isn't installed yet.
    private func installMask(_ path: CGPath) {
        guard let layer = container?.layer, layer.mask == nil else { return }
        maskLayer.path = path
        maskLayer.frame = layer.bounds
        layer.mask = maskLayer
    }

    /// Animates the mask to `path`, continuing from wherever an interrupted animation was. Only the newest call completes.
    private func reveal(to path: CGPath, duration: TimeInterval, curve: CAMediaTimingFunction, completion: @escaping @MainActor () -> Void) {
        isAnimating = true
        animationToken += 1
        let token = animationToken
        let from = maskLayer.presentation()?.path ?? maskLayer.path
        maskLayer.removeAnimation(forKey: "reveal")
        maskLayer.path = path
        guard duration > 0.02, let from else { isAnimating = false; completion(); return }
        CATransaction.begin()
        CATransaction.setCompletionBlock { [weak self] in
            Task { @MainActor in if self?.animationToken == token { completion() } }
        }
        let a = CABasicAnimation(keyPath: "path")
        a.fromValue = from
        a.toValue = path
        a.duration = duration
        a.timingFunction = curve
        // Ask for the display's full rate (120 Hz on ProMotion) for these few hundred ms; idle it drops back down.
        a.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
        maskLayer.add(a, forKey: "reveal")
        CATransaction.commit()
    }

    func showCollapsed(fromHover: Bool = false, animated: Bool = true) {
        expandTask?.cancel()
        watchTask?.cancel()
        guard let panel else { return }
        let wasExpanded = isExpanded
        isExpanded = false
        pointerHasEntered = false
        if !fromHover { hoverArmed = false }
        NotificationCenter.default.post(name: .booNotchExpansionChanged, object: false)

        let c = collapsedRect()
        let reduce = preferences.reduceMotion || !animated || !wasExpanded
        state.fadeDuration = reduce ? 0.01 : 0.16
        state.expanded = false
        panel.orderFrontRegardless()
        let finish: @MainActor () -> Void = { [weak self] in
            guard let self, !self.isExpanded else { return }
            self.container?.layer?.mask = nil
            panel.setFrame(c, display: true)
            self.state.contentMounted = false
            self.isAnimating = false
            if panel.isKeyWindow { panel.resignKey() }
            // Re-arm only once the pointer is truly off the pill.
            self.hoverArmed = !self.pointerInsidePanel()
            self.finishAnimation()
        }
        if reduce { animationToken += 1; finish(); return }

        // The window must hold both shapes while the mask shrinks; content is bottom-anchored, so this doesn't move it.
        let e = screenGeometry.expandedFrame(followActive: preferences.followActiveDisplay)
        let u = e.union(c)
        installMask(expandedPath(e, u))
        if panel.frame != u { panel.setFrame(u, display: true) }
        isAnimating = true
        animationToken += 1
        let token = animationToken
        // Content fades out first, then the black shape shrinks back into the notch.
        // The shrink starts while the content is still fading, so the close reads as one motion with no dead beat.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            guard let self, self.animationToken == token, !self.isExpanded else { return } // a newer expand/collapse took over
            self.reveal(to: self.collapsedPath(c, u), duration: 0.26, curve: CAMediaTimingFunction(controlPoints: 0.32, 0.0, 0.16, 1.0), completion: finish)
        }
    }

    func showExpanded(fromHover: Bool = false) {
        expandTask?.cancel()
        guard let panel else { return }
        isExpanded = true
        suppressHoverExpand = false
        hoverArmed = true
        pointerHasEntered = pointerInsidePanel()

        let e = screenGeometry.expandedFrame(followActive: preferences.followActiveDisplay)
        let c = collapsedRect()
        let u = e.union(c)
        state.expandedSize = e.size
        let reduce = preferences.reduceMotion
        state.fadeDuration = reduce ? 0.01 : 0.16
        // Start as exactly the pill's shape, then mount the card underneath the mask: the window can grow invisibly.
        installMask(collapsedPath(c, u))
        state.contentMounted = true
        if panel.frame != u { panel.setFrame(u, display: true) }
        // Build and draw the card NOW, hidden behind the pill-shaped mask. The mask animation only starts on the next
        // turn: its clock begins when it is added, so heavy mounting after that would eat the first frames of the motion.
        hosting?.layoutSubtreeIfNeeded()
        panel.displayIfNeeded()
        CATransaction.flush()
        panel.orderFrontRegardless()
        isAnimating = true
        animationToken += 1
        let token = animationToken
        DispatchQueue.main.async { [weak self] in
            guard let self, self.animationToken == token, self.isExpanded else { return } // collapsed again in the meantime
            self.state.expanded = true // starts the content fade
            self.reveal(to: self.expandedPath(e, u), duration: reduce ? 0 : 0.3, curve: CAMediaTimingFunction(controlPoints: 0.2, 0.9, 0.24, 1.0)) { [weak self] in
                guard let self else { return }
                // Drop the transparent strip above the card so the menu bar underneath stays clickable.
                if self.isExpanded, panel.frame != e { panel.setFrame(e, display: true) }
                self.isAnimating = false
            }
        }
        if !fromHover {
            NSApp.activate(ignoringOtherApps: true)
            panel.makeKeyAndOrderFront(nil)
        }
        NotificationCenter.default.post(name: .booNotchExpansionChanged, object: true)
        watchPointer()
    }

    func toggleExpanded() {
        if isExpanded {
            showCollapsed(fromHover: false)
        } else {
            showExpanded(fromHover: false)
        }
    }

    func reposition() {
        guard let panel else { return }
        if isExpanded {
            let frame = screenGeometry.expandedFrame(followActive: preferences.followActiveDisplay)
            state.expandedSize = frame.size
            panel.setFrame(frame, display: true)
            maskLayer.frame = CGRect(origin: .zero, size: frame.size)
        } else {
            panel.setFrame(collapsedRect(), display: true)
        }
    }

    func applySharingPolicy() {
        guard let panel else { return }
        screenCapturePrivacy.apply(to: panel, hide: preferences.hideFromScreenCapture)
    }

    func stepAsideForFullScreen(_ active: Bool) {
        guard let panel else { return }
        if active {
            panel.alphaValue = 0
            panel.ignoresMouseEvents = true
        } else {
            panel.alphaValue = 1
            panel.ignoresMouseEvents = false
        }
    }
}

/// Keeps the reveal mask the same size as the window whenever the window is resized.
final class MaskContainer: NSView {
    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer?.mask?.frame = CGRect(origin: .zero, size: newSize)
        CATransaction.commit()
    }
}

final class KeyablePanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

extension Notification.Name {
    static let booNotchExpansionChanged = Notification.Name("booNotchExpansionChanged")
}
