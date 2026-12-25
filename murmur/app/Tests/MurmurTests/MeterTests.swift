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
    #expect(meter.heights[3] > meter.heights[0] && meter.heights[3] > meter.heights[6])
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


@Test func waveformMatchesTheIconAtFullVolume() {
    let count = Double(Waveform.peaks.count)
    #expect(count * Waveform.barWidth + (count - 1) * Waveform.gap == Waveform.width)
    #expect(Waveform.peaks.max() == Waveform.height)
    var meter = VoiceMeter()
    #expect(meter.heights.allSatisfy { $0 == Waveform.minimum })
    for _ in 0..<60 { meter.sample(1) }
    #expect(zip(meter.heights, Waveform.peaks).allSatisfy { abs($0 - $1) < 0.001 })
}
