import AppKit
import OSLog
import Carbon.HIToolbox

enum DictationShortcut: Equatable {
    case fn, shiftFn

    enum Action: Equatable {
        case start, stop(submit: Bool)
    }

    func action(isRecording: Bool) -> Action? {
        switch self {
        case .fn: isRecording ? .stop(submit: true) : .start
        case .shiftFn: isRecording ? .stop(submit: false) : nil
        }
    }
}

struct FnTap {
    private var pressedAt: TimeInterval?
    private var shifted = false

    mutating func cancel() {
        pressedAt = nil
        shifted = false
    }

    mutating func flagsChanged(key: Int64, flags: CGEventFlags, time: TimeInterval) -> DictationShortcut? {
        guard flags.isDisjoint(with: [.maskCommand, .maskAlternate, .maskControl]) else {
            cancel()
            return nil
        }
        if key == kVK_Shift || key == kVK_RightShift {
            // The two keys can be released in either order.
            if pressedAt != nil && flags.contains(.maskShift) { shifted = true }
            return nil
        }
        guard key == kVK_Function else {
            cancel()
            return nil
        }
        if flags.contains(.maskSecondaryFn) {
            if pressedAt == nil { pressedAt = time }
            shifted = shifted || flags.contains(.maskShift)
            return nil
        }
        defer { cancel() }
        guard let start = pressedAt, (0...0.65).contains(time - start) else { return nil }
        return shifted || flags.contains(.maskShift) ? .shiftFn : .fn
    }
}

@MainActor
final class Keyboard {
    private var monitor: CFMachPort?
    var onEscape: (() -> Void)?
    var isActive: Bool { monitor.map { CGEvent.tapIsEnabled(tap: $0) } ?? false }
    private var tap = FnTap()
    private var toggle: ((DictationShortcut) -> Void)?
    private(set) var inputRevision: UInt64 = 0
    static let ownEvent: Int64 = 0x4D55524D5552

    // Observe Fn, Shift, Escape and intervening input without reading typed text.
    // The tap stays listen-only, so shortcuts still reach the active app.
    func start(_ toggle: @escaping @MainActor (DictationShortcut) -> Void) {
        guard monitor == nil else { return }
        let types: [CGEventType] = [.flagsChanged, .keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown]
        let mask = types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
        guard let port = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap,
            options: .listenOnly, eventsOfInterest: mask, callback: { _, type, event, context in
                if let context {
                    let keyboard = Unmanaged<Keyboard>.fromOpaque(context).takeUnretainedValue()
                    MainActor.assumeIsolated { keyboard.handle(type, event) }
                }
                return Unmanaged.passUnretained(event)
            }, userInfo: Unmanaged.passUnretained(self).toOpaque()) else { return }
        self.toggle = toggle
        monitor = port
        let source = CFMachPortCreateRunLoopSource(nil, port, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: port, enable: true)
    }

    func handle(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            tap.cancel()
            inputRevision &+= 1
            if let monitor { CGEvent.tapEnable(tap: monitor, enable: true) }
            return
        }
        guard type == .flagsChanged else {
            // A duplicate key-down for the Fn modifier is part of the gesture.
            // Only flagsChanged generates taps. Never reset a real edit or click.
            if type == .keyDown && event.getIntegerValueField(.keyboardEventKeycode) == kVK_Function {
                return
            }
            if event.getIntegerValueField(.eventSourceUserData) != Self.ownEvent {
                tap.cancel()
                inputRevision &+= 1
                if type == .keyDown,
                   event.getIntegerValueField(.keyboardEventKeycode) == kVK_Escape,
                   event.getIntegerValueField(.keyboardEventAutorepeat) == 0,
                   event.flags.isDisjoint(with: [.maskCommand, .maskControl, .maskAlternate, .maskShift]) {
                    onEscape?()
                }
            }
            return
        }
        let time = Double(event.timestamp) / 1_000_000_000
        if let action = tap.flagsChanged(key: event.getIntegerValueField(.keyboardEventKeycode),
                                         flags: event.flags, time: time) {
            // Keep capture and network setup outside the event tap callback.
            Task { @MainActor in self.toggle?(action) }
        }
    }

    func stop() {
        if let monitor { CFMachPortInvalidate(monitor) }
        monitor = nil
        toggle = nil
        tap.cancel()
        inputRevision &+= 1
    }
}

@MainActor
struct PasteTarget {
    private let app = NSWorkspace.shared.frontmostApplication
    private let keyboard: Keyboard
    private let revision: UInt64

    init(keyboard: Keyboard) {
        self.keyboard = keyboard
        revision = keyboard.inputRevision
    }

    enum Block: String {
        case limit = "10-minute limit reached"
        case focus = "Active app changed"
        case input = "Keyboard or mouse input detected"
        case monitoring = "Input monitoring paused"
        case secure = "Secure input active"
        case permission = "Accessibility permission needed"
        case event = "Couldn’t create keystroke"
    }

    func deliver(_ text: String, copyOnly: Bool = false) throws -> Block? {
        let board = NSPasteboard.general
        board.clearContents()
        guard board.setString(text, forType: .string) else { throw PasteError() }
        return copyOnly ? .limit : postKey(kVK_ANSI_V, flags: .maskCommand)
    }

    func submit() -> Block? {
        return postKey(kVK_Return, flags: [])
    }

    // Recheck the destination for each keystroke, including a delayed Return.
    private func postKey(_ code: Int, flags: CGEventFlags) -> Block? {
        func blocked(_ reason: Block) -> Block {
            // Only a fixed category, never the key, the app name or the transcript.
            Logger(subsystem: "sh.aak.murmur", category: "Delivery")
                .notice("Delivery skipped: \(reason.rawValue, privacy: .public)")
            return reason
        }
        guard let app, app != NSRunningApplication.current, !app.isTerminated,
              NSWorkspace.shared.frontmostApplication == app else { return blocked(.focus) }
        guard keyboard.isActive else { return blocked(.monitoring) }
        guard keyboard.inputRevision == revision else { return blocked(.input) }
        guard !IsSecureEventInputEnabled() else { return blocked(.secure) }
        guard CGPreflightPostEventAccess() else { return blocked(.permission) }
        guard let down = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(code), keyDown: true),
              let up = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(code), keyDown: false)
        else { return blocked(.event) }
        down.setIntegerValueField(.eventSourceUserData, value: Keyboard.ownEvent)
        up.setIntegerValueField(.eventSourceUserData, value: Keyboard.ownEvent)
        down.flags = flags
        up.flags = flags
        down.postToPid(app.processIdentifier)
        up.postToPid(app.processIdentifier)
        return nil
    }

    private struct PasteError: LocalizedError {
        var errorDescription: String? { "Couldn’t write to the clipboard." }
    }
}
