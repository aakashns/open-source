import Carbon.HIToolbox
import CoreGraphics
import Testing
@testable import Murmur

@Test @MainActor func onlyPlainEscapeCancelsOnceWithoutPostingAnyEvents() throws {
    let keyboard = Keyboard()
    var cancellations = 0
    keyboard.onEscape = { cancellations += 1 }
    let event = try #require(CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_Escape), keyDown: true))
    event.flags = []
    keyboard.handle(.keyDown, event)
    #expect(cancellations == 1)
    #expect(keyboard.inputRevision == 1)
    event.setIntegerValueField(.keyboardEventAutorepeat, value: 1)
    keyboard.handle(.keyDown, event)
    event.setIntegerValueField(.keyboardEventAutorepeat, value: 0)
    event.flags = [.maskCommand, .maskAlternate]
    keyboard.handle(.keyDown, event)
    event.flags = []
    keyboard.handle(.leftMouseDown, event)
    event.setIntegerValueField(.keyboardEventKeycode, value: Int64(kVK_Return))
    keyboard.handle(.keyDown, event)
    #expect(cancellations == 1)
}
