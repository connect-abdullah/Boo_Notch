import SwiftUI
import AppKit

/// AppKit-backed field so typing works in the floating notch without Write with Siri.
struct FocusableTextField: NSViewRepresentable {
    @Binding var text: String
    var placeholder: String
    var fontSize: CGFloat = 13
    var onSubmit: (() -> Void)?
    var mono: Bool = false

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> FirstMouseTextField {
        let field = FirstMouseTextField(string: text)
        field.placeholderString = placeholder
        field.isBordered = false
        field.isBezeled = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.font = mono
            ? NSFont.monospacedSystemFont(ofSize: fontSize, weight: .regular)
            : NSFont.systemFont(ofSize: fontSize, weight: .medium)
        field.textColor = BOOTheme.nsInk
        field.placeholderAttributedString = NSAttributedString(
            string: placeholder,
            attributes: [
                .foregroundColor: BOOTheme.nsInk.withAlphaComponent(0.55),
                .font: field.font as Any
            ]
        )
        field.appearance = NSAppearance(named: .aqua) // ink-on-pastel regardless of system dark mode
        field.delegate = context.coordinator
        field.target = context.coordinator
        field.action = #selector(Coordinator.submit(_:))
        field.maximumNumberOfLines = 1
        field.cell?.sendsActionOnEndEditing = false
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return field
    }

    func updateNSView(_ nsView: FirstMouseTextField, context: Context) {
        if nsView.stringValue != text {
            if let editor = nsView.currentEditor() {
                if text.isEmpty { editor.string = "" } // a programmatic reset must clear a field that is being edited
            } else {
                nsView.stringValue = text
            }
        }
        context.coordinator.parent = self
    }

    final class Coordinator: NSObject, NSTextFieldDelegate {
        var parent: FocusableTextField
        init(_ parent: FocusableTextField) { self.parent = parent }

        func controlTextDidChange(_ obj: Notification) {
            guard let field = obj.object as? NSTextField else { return }
            parent.text = field.stringValue
        }

        @objc func submit(_ sender: NSTextField) {
            parent.text = sender.stringValue
            parent.onSubmit?()
        }

        func controlTextDidBeginEditing(_ obj: Notification) {
            if let field = obj.object as? NSTextField,
               let editor = field.currentEditor() as? NSTextView {
                WritingToolsSupport.disable(on: editor)
            }
            NSApp.activate(ignoringOtherApps: true)
            (obj.object as? NSTextField)?.window?.makeKey()
        }

        func control(_ control: NSControl, textView: NSTextView, doCommandBy commandSelector: Selector) -> Bool {
            WritingToolsSupport.disable(on: textView)
            if commandSelector == #selector(NSResponder.insertNewline(_:)) {
                parent.onSubmit?()
                return true
            }
            return false
        }
    }
}

final class FirstMouseTextField: NSTextField {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        super.mouseDown(with: event)
    }
}

struct FocusableTextEditor: NSViewRepresentable {
    @Binding var text: String
    /// Change it together with `text` to replace what is in the editor even while it has the cursor.
    var revision = 0

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = FirstMouseScrollView()
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = false
        scroll.borderType = .noBorder
        scroll.drawsBackground = false
        scroll.autohidesScrollers = true
        scroll.scrollerStyle = .overlay
        scroll.verticalScroller = SubtleScroller()

        let tv = FirstMouseTextView(frame: NSRect(x: 0, y: 0, width: 200, height: 120))
        tv.delegate = context.coordinator
        tv.isRichText = false
        let style = NSMutableParagraphStyle()
        style.alignment = .left
        style.lineSpacing = 3
        style.lineBreakMode = .byWordWrapping
        let font = NSFont.systemFont(ofSize: 13)
        tv.appearance = NSAppearance(named: .aqua) // ink-on-pastel regardless of system dark mode
        tv.font = font
        tv.defaultParagraphStyle = style
        tv.typingAttributes = [.font: font, .foregroundColor: BOOTheme.nsInk, .paragraphStyle: style]
        tv.backgroundColor = .clear
        tv.drawsBackground = false
        tv.textColor = BOOTheme.nsInk
        tv.insertionPointColor = BOOTheme.nsInk
        tv.selectedTextAttributes = [.backgroundColor: BOOTheme.nsInk.withAlphaComponent(0.18)]
        tv.textContainerInset = NSSize(width: 6, height: 8)
        tv.string = text
        tv.allowsUndo = true
        tv.isEditable = true
        tv.isSelectable = true
        tv.isVerticallyResizable = true
        tv.isHorizontallyResizable = false
        tv.autoresizingMask = [.width]
        tv.textContainer?.containerSize = NSSize(width: 200, height: CGFloat.greatestFiniteMagnitude)
        tv.textContainer?.widthTracksTextView = true
        tv.minSize = NSSize(width: 0, height: 0)
        tv.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        WritingToolsSupport.disable(on: tv)

        scroll.documentView = tv
        context.coordinator.textView = tv
        return scroll
    }

    func updateNSView(_ nsView: NSScrollView, context: Context) {
        guard let tv = nsView.documentView as? NSTextView else { return }
        let width = max(nsView.bounds.width, 50)
        tv.minSize = NSSize(width: width, height: 0)
        tv.textContainer?.containerSize = NSSize(width: width, height: CGFloat.greatestFiniteMagnitude)
        // While typing, SwiftUI can hand back an older text; only a new revision replaces it under the cursor.
        let replaced = context.coordinator.revision != revision
        context.coordinator.revision = revision
        if tv.string != text, replaced || tv.window?.firstResponder !== tv {
            tv.string = text
            tv.textColor = BOOTheme.nsInk
        }
        context.coordinator.parent = self
        WritingToolsSupport.disable(on: tv)
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: FocusableTextEditor
        var revision: Int
        weak var textView: NSTextView?
        init(_ parent: FocusableTextEditor) { self.parent = parent; revision = parent.revision }

        func textDidBeginEditing(_ notification: Notification) {
            if let tv = notification.object as? NSTextView {
                WritingToolsSupport.disable(on: tv)
                NSApp.activate(ignoringOtherApps: true)
                tv.window?.makeKey()
            }
        }

        func textDidChange(_ notification: Notification) {
            guard let tv = notification.object as? NSTextView else { return }
            parent.text = tv.string
        }

        func textView(_ textView: NSTextView, shouldChangeTextIn affectedCharRange: NSRange, replacementString: String?) -> Bool {
            WritingToolsSupport.disable(on: textView)
            return true
        }
    }
}

final class FirstMouseTextView: NSTextView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        window?.makeFirstResponder(self)
        super.mouseDown(with: event)
    }

    override var acceptsFirstResponder: Bool { true }
}

final class FirstMouseScrollView: NSScrollView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// Hairline, rounded thumb tinted with the card's ink; no track.
final class SubtleScroller: NSScroller {
    override class var isCompatibleWithOverlayScrollers: Bool { true }
    override class func scrollerWidth(for controlSize: NSControl.ControlSize, scrollerStyle: NSScroller.Style) -> CGFloat { 8 }
    override func drawKnobSlot(in slotRect: NSRect, highlight flag: Bool) {}
    override func drawKnob() {
        let r = rect(for: .knob).insetBy(dx: 2.5, dy: 2)
        guard r.width > 0, r.height > 0 else { return }
        BOOTheme.nsInk.withAlphaComponent(0.26).setFill()
        NSBezierPath(roundedRect: r, xRadius: r.width / 2, yRadius: r.width / 2).fill()
    }
}
