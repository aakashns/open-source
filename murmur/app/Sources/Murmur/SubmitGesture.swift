import Foundation

/// A second Fn tap and the paste can arrive in either order.
/// Only the tap has a deadline. A slow transcription can still finish later.
@MainActor
final class SubmitGesture {
    private enum State {
        case waiting
        case queued
        case pasted(() -> Void)
        case sent
    }

    private let stoppedAt: TimeInterval
    private var state = State.waiting

    init(stoppedAt: TimeInterval) {
        self.stoppedAt = stoppedAt
    }

    /// Return false when this tap belongs to a new dictation.
    func consumeTap(at time: TimeInterval) -> Bool {
        guard (0...2).contains(time - stoppedAt) else { return false }
        switch state {
        case .waiting:
            state = .queued
        case .pasted(let submit):
            state = .sent
            submit()
        case .queued, .sent:
            break
        }
        return true
    }

    func didPaste(submit: @escaping () -> Void) {
        switch state {
        case .waiting:
            state = .pasted(submit)
        case .queued:
            state = .sent
            submit()
        case .pasted, .sent:
            break
        }
    }
}
