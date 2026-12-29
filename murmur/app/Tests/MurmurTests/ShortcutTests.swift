import Carbon.HIToolbox
import CoreGraphics
import Testing
@testable import Murmur

private let fn = Int64(kVK_Function)

@Test func plainFnStartsWhenIdleAndSubmitsExactlyOnceWhenRecording() {
    var tap = FnTap()
    for t in [1.0, 1.2, 1.4] {
        #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: t) == nil)
        let shortcut = tap.flagsChanged(key: fn, flags: [], time: t + 0.1)
        #expect(shortcut?.action(isRecording: false) == .start)
        #expect(shortcut?.action(isRecording: true) == .stop(submit: true))
        #expect(tap.flagsChanged(key: fn, flags: [], time: t + 0.11) == nil)
    }
}

@Test(arguments: [kVK_Shift, kVK_RightShift], [true, false])
func shiftedTapPastesOnlyInEitherReleaseOrder(key: Int, releaseFnFirst: Bool) {
    let shift = Int64(key)
    for pressFnFirst in [false, true] {
        var tap = FnTap()
        let first: CGEventFlags = pressFnFirst ? .maskSecondaryFn : .maskShift
        #expect(tap.flagsChanged(key: pressFnFirst ? fn : shift, flags: first, time: 0) == nil)
        #expect(tap.flagsChanged(key: pressFnFirst ? shift : fn,
                                 flags: [.maskSecondaryFn, .maskShift], time: 0.1) == nil)
        let remaining: CGEventFlags = releaseFnFirst ? .maskShift : .maskSecondaryFn
        let firstUp = tap.flagsChanged(key: releaseFnFirst ? fn : shift, flags: remaining, time: 0.2)
        let lastUp = tap.flagsChanged(key: releaseFnFirst ? shift : fn, flags: [], time: 0.3)
        #expect([firstUp, lastUp].compactMap { $0 } == [.shiftFn])
        #expect((firstUp ?? lastUp)?.action(isRecording: true) == .stop(submit: false))
        #expect((firstUp ?? lastUp)?.action(isRecording: false) == nil)
        #expect(tap.flagsChanged(key: fn, flags: [], time: 0.31) == nil)
        #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: 0.4) == nil)
        #expect(tap.flagsChanged(key: fn, flags: [], time: 0.5) == .fn)
    }
}

@Test func shiftFirstSeenOnFnReleaseStillPreventsSubmission() {
    var tap = FnTap()
    #expect(tap.flagsChanged(key: fn, flags: .maskSecondaryFn, time: 0) == nil)
    let finish = tap.flagsChanged(key: fn, flags: .maskShift, time: 0.1)
    #expect(finish?.action(isRecording: true) == .stop(submit: false))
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
