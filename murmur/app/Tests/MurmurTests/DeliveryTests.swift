import Carbon.HIToolbox
import CoreGraphics
import Testing
@testable import Murmur

@Test @MainActor func secondFnIsNotAnEditAndDoesNotEraseInterveningInput() throws {
    let keyboard = Keyboard()
    func key(_ code: Int) throws -> CGEvent {
        try #require(CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(code), keyDown: true))
    }
    let fn = try key(kVK_Function)
    func tap() {
        fn.flags = .maskSecondaryFn
        keyboard.handle(.flagsChanged, fn)
        keyboard.handle(.keyDown, fn)
        fn.flags = []
        keyboard.handle(.flagsChanged, fn)
    }
    tap()
    let stopped = keyboard.inputRevision
    tap()
    #expect(keyboard.inputRevision == stopped)
    let typing = try key(kVK_ANSI_A)
    keyboard.handle(.keyDown, typing)
    tap()
    #expect(keyboard.inputRevision == stopped + 1)
    keyboard.handle(.leftMouseDown, fn)
    tap()
    #expect(keyboard.inputRevision == stopped + 2)
}
