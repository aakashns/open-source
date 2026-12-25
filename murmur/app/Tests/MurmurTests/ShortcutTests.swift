import Carbon.HIToolbox
import CoreGraphics
import Testing
@testable import Murmur

private let fn = Int64(kVK_Function)

@Test func plainTapsNeverSubmit() {
    var tap = FnTap()
    for t in [1.0, 1.2, 1.4] {
        #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: t) == nil)
        #expect(tap.flagsChanged(key: fn, flags: [], time: t + 0.1) == .toggle)
        #expect(tap.flagsChanged(key: fn, flags: [], time: t + 0.11) == nil)
    }
}

@Test(arguments: [kVK_Shift, kVK_RightShift])
func holdShiftAndReleaseFnFirst(key: Int) {
    var tap = FnTap()
    #expect(tap.flagsChanged(key: Int64(key), flags: .maskShift, time: 0) == nil)
    #expect(tap.flagsChanged(key: fn, flags: [.maskSecondaryFn, .maskShift], time: 1) == nil)
    #expect(tap.flagsChanged(key: fn, flags: .maskShift, time: 1.1) == .pasteAndReturn)
    #expect(tap.flagsChanged(key: Int64(key), flags: [], time: 1.2) == nil)
}

@Test func releasingShiftEarlyStillSubmitsExactlyOnce() {
    var tap = FnTap()
    #expect(tap.flagsChanged(key: fn, flags: [.maskSecondaryFn, .maskShift], time: 0) == nil)
    #expect(tap.flagsChanged(key: Int64(kVK_Shift), flags: .maskSecondaryFn, time: 0.1) == nil)
    #expect(tap.flagsChanged(key: fn, flags: [], time: 0.2) == .pasteAndReturn)
    #expect(tap.flagsChanged(key: fn, flags: [], time: 0.3) == nil)
    #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: 0.4) == nil)
    #expect(tap.flagsChanged(key: fn, flags: [], time: 0.5) == .toggle)
}

@Test func fnThenShiftIsAlsoRecognized() {
    var tap = FnTap()
    #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: 0) == nil)
    #expect(tap.flagsChanged(key: Int64(kVK_RightShift), flags: [.maskSecondaryFn, .maskShift], time: 0.1) == nil)
    #expect(tap.flagsChanged(key: fn, flags: .maskShift, time: 0.2) == .pasteAndReturn)
}

@Test func holdsAndOtherShortcutsDoNotFire() {
    var tap = FnTap()
    for modifier in [CGEventFlags.maskCommand, .maskAlternate, .maskControl] {
        #expect(tap.flagsChanged(key: fn, flags: [.maskSecondaryFn, .maskShift, modifier], time: 0) == nil)
        #expect(tap.flagsChanged(key: fn, flags: [], time: 0.1) == nil)
    }
    #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: 1) == nil)
    #expect(tap.flagsChanged(key: fn, flags: [], time: 2) == nil)
    #expect(tap.flagsChanged(key: fn, flags: [.maskShift, .maskSecondaryFn], time: 3) == nil)
    tap.cancel()
    #expect(tap.flagsChanged(key: fn, flags: .maskShift, time: 3.1) == nil)
}
