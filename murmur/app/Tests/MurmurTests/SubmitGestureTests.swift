import Testing
@testable import Murmur

@MainActor
struct SubmitGestureTests {
    @Test func singleStopOnlyPastes() {
        let gesture = SubmitGesture(stoppedAt: 10)
        var returns = 0
        gesture.didPaste { returns += 1 }
        #expect(returns == 0)
        #expect(!gesture.consumeTap(at: 12.001))
        #expect(returns == 0)
    }

    @Test func secondTapQueuesUntilPasteEvenWhenTranscriptionIsSlow() {
        let gesture = SubmitGesture(stoppedAt: 10)
        var returns = 0
        #expect(gesture.consumeTap(at: 10.2))
        #expect(gesture.consumeTap(at: 10.4))
        #expect(returns == 0)
        #expect(!gesture.consumeTap(at: 13))
        gesture.didPaste { returns += 1 }
        #expect(returns == 1)
    }

    @Test func secondTapAfterFastPasteSubmitsOnce() {
        let gesture = SubmitGesture(stoppedAt: 10)
        var returns = 0
        gesture.didPaste { returns += 1 }
        #expect(gesture.consumeTap(at: 11.2))
        #expect(returns == 1)
        #expect(gesture.consumeTap(at: 11.4))
        #expect(returns == 1)
        #expect(!gesture.consumeTap(at: 13))
    }

    @Test func twoSecondDeadlineStartsAtStop() {
        for (time, accepted) in [(9.9, false), (11.99, true), (12.0, true), (12.01, false)] {
            let gesture = SubmitGesture(stoppedAt: 10)
            var returns = 0
            #expect(gesture.consumeTap(at: time) == accepted)
            gesture.didPaste { returns += 1 }
            #expect(returns == (accepted ? 1 : 0))
        }
    }

    @Test func discardedRequestDoesNotCarryOver() {
        var gesture = SubmitGesture(stoppedAt: 1)
        #expect(gesture.consumeTap(at: 1.2))
        gesture = SubmitGesture(stoppedAt: 4)
        var returns = 0
        gesture.didPaste { returns += 1 }
        #expect(returns == 0)
    }
}
