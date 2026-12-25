import AVFoundation

@MainActor
final class Recorder {
    static let limitSeconds = 10 * 60
    private let audio: AVAudioRecorder
    private let directory: URL

    init() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("Murmur-\(UUID())")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700])
        do {
            audio = try AVAudioRecorder(url: directory.appendingPathComponent("speech.m4a"), settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 24_000,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 64_000
            ])
            audio.isMeteringEnabled = true
            guard audio.record(forDuration: TimeInterval(Self.limitSeconds)) else { throw DictationError.noAudio }
        } catch {
            try? FileManager.default.removeItem(at: directory)
            throw error
        }
    }

    var isRecording: Bool { audio.isRecording }
    var seconds: Int { Int(audio.currentTime) }

    // AVAudioRecorder resets currentTime when it reaches its duration limit.
    // Read the finalized file to distinguish a full take from a device interruption.
    var reachedLimit: Bool {
        guard let file = try? AVAudioFile(forReading: audio.url) else { return false }
        return Double(file.length) / file.processingFormat.sampleRate >= Double(Self.limitSeconds) - 0.25
    }

    func level() -> Double {
        audio.updateMeters()
        let db = Double(audio.averagePower(forChannel: 0))
        return min(1, max(0, (db + 55) / 48))
    }

    func finish() throws -> Data {
        let duration = audio.currentTime
        let completed = !audio.isRecording && reachedLimit
        audio.stop()
        defer { discard() }
        guard completed || duration >= 0.2 else { throw DictationError.noAudio }
        return try Data(contentsOf: audio.url)
    }

    func discard() {
        if audio.isRecording { audio.stop() }
        try? FileManager.default.removeItem(at: directory)
    }
}
