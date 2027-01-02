import AVFoundation
import Testing
@testable import Murmur

@Test func systemMicrophoneFollowsMacInput() throws {
    #expect(Microphone.selected("", in: []) == .system)
    if let current = AVCaptureDevice.default(for: .audio) {
        #expect(try Microphone.input(id: Microphone.system.id).uniqueID == current.uniqueID)
    } else {
        #expect(throws: DictationError.microphoneUnavailable) {
            try Microphone.input(id: Microphone.system.id)
        }
    }
}

@Test func microphoneSelectionSurvivesReorderingAndReconnection() {
    let first = Microphone(id: "one", name: "USB Audio")
    let second = Microphone(id: "two", name: "USB Audio")
    let renamed = Microphone(id: second.id, name: "Studio")
    #expect(Microphone.selected(second.id, in: [first, second]) == second)
    #expect(Microphone.selected(second.id, in: [first]) == nil)
    #expect(Microphone.selected(second.id, in: [renamed, first]) == renamed)
}

@Test func disconnectedMicrophoneDoesNotStartRecordingOnDefault() async {
    let recording = Recorder()
    await #expect(throws: DictationError.microphoneUnavailable) {
        try await recording.start(microphoneID: "missing-\(UUID())")
    }
}

@Test func recordingEndDistinguishesLimitFromInterruption() {
    #expect(Recorder.End(error: nil) == .stopped)
    #expect(Recorder.End(error: AVError(.maximumDurationReached)) == .limit)
    #expect(Recorder.End(error: AVError(.deviceWasDisconnected)) == .interrupted)
    #expect(Recorder.End(error: CocoaError(.fileWriteOutOfSpace)) == .interrupted)
}
