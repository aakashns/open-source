import Testing
@testable import Murmur

@Test func barsStayInPlaceAndEaseTowardSpeechAndSilence() {
    var meter = VoiceMeter()
    #expect(meter.bars.count == 7)
    #expect(meter.bars.allSatisfy { $0 == 0 })
    meter.sample(0.8)
    let first = meter.bars
    #expect(first.allSatisfy { $0 > 0 && $0 < 0.5 })
    for _ in 0..<15 { meter.sample(0.8) }
    let peak = meter.bars
    #expect(zip(first, peak).allSatisfy { $0 < $1 && $1 <= 1 })
    #expect(peak[3] > peak[0] && peak[3] > peak[6])
    meter.sample(0)
    #expect(zip(meter.bars, peak).allSatisfy { $0 < $1 && $0 > 0 })
    for _ in 0..<75 { meter.sample(0) }
    #expect(meter.bars.allSatisfy { $0 < 0.001 })
}

@Test @MainActor func recordingTimeAndLimit() {
    #expect(Recorder.limitSeconds == 600)
    #expect(Bubble.timeLabel(0) == "0:00")
    #expect(Bubble.timeLabel(59) == "0:59")
    #expect(Bubble.timeLabel(60) == "1:00")
    #expect(Bubble.timeLabel(599) == "9:59")
    #expect(Bubble.timeLabel(Recorder.limitSeconds) == "10:00")
}
