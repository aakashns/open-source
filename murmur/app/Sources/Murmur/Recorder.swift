import AVFoundation

// Keep blocking capture-session operations off the main thread.
actor Recorder {
    static let limitSeconds = 10 * 60
    private let session = AVCaptureSession()
    private let output = AVCaptureAudioFileOutput()
    private let directory = FileManager.default.temporaryDirectory.appendingPathComponent("Murmur-\(UUID())")
    private var url: URL { directory.appendingPathComponent("speech.m4a") }
    private var microphone: AVCaptureDevice?
    private var delegate: Delegate?
    private var end: End?
    private var waiting: CheckedContinuation<End, Never>?

    enum End {
        case stopped, limit, interrupted

        init(error: Error?) {
            if let error = error as? AVError, error.code == .maximumDurationReached {
                self = .limit
            } else {
                self = error == nil ? .stopped : .interrupted
            }
        }
    }

    func start(microphoneID: String) throws {
        try Task.checkCancellation()
        let device = try Microphone.input(id: microphoneID)
        let input = try AVCaptureDeviceInput(device: device)
        guard session.canAddInput(input) else { throw DictationError.noAudio }
        session.addInput(input)
        microphone = device
        guard session.canAddOutput(output) else { throw DictationError.noAudio }
        session.addOutput(output)
        output.audioSettings = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 24_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 64_000
        ]
        output.maxRecordedDuration = CMTime(value: Int64(Self.limitSeconds), timescale: 1)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700])
        session.startRunning()
        guard session.isRunning, !Task.isCancelled else {
            discard()
            throw DictationError.noAudio
        }
        let delegate = Delegate { [weak self] result in
            Task { await self?.completed(result) }
        }
        self.delegate = delegate
        output.startRecording(to: url, outputFileType: .m4a, recordingDelegate: delegate)
    }

    func sample() -> (seconds: Int, level: Double, end: End?) {
        let duration = output.recordedDuration.seconds
        let db = output.connection(with: .audio)?.audioChannels.map(\.averagePowerLevel).max() ?? -55
        let level = min(1, max(0, (Double(db) + 55) / 48))
        let status = end ?? (session.isRunning && microphone?.isConnected == true ? nil : .interrupted)
        return (duration.isFinite ? Int(duration) : 0, level, status)
    }

    private func completed(_ result: End) {
        end = result
        waiting?.resume(returning: result)
        waiting = nil
    }

    func finish() async throws -> (audio: Data, atLimit: Bool) {
        defer { discard() }
        guard delegate != nil else { throw DictationError.noAudio }
        // The file may still be flushing, even when isRecording is already false.
        let result: End
        if let end {
            // Only the time limit should deliver audio without an explicit stop.
            guard end == .limit else { throw DictationError.noAudio }
            result = end
        } else {
            output.stopRecording()
            result = await withCheckedContinuation { waiting = $0 }
        }
        try Task.checkCancellation()
        guard result != .interrupted, microphone?.isConnected == true,
              let file = try? AVAudioFile(forReading: url),
              Double(file.length) / file.processingFormat.sampleRate >= 0.2 else {
            throw DictationError.noAudio
        }
        return (try Data(contentsOf: url), result == .limit)
    }

    func discard() {
        if delegate != nil && end == nil { output.stopRecording() }
        session.stopRunning()
        try? FileManager.default.removeItem(at: directory)
    }

    private final class Delegate: NSObject, AVCaptureFileOutputRecordingDelegate, Sendable {
        let complete: @Sendable (End) -> Void

        init(complete: @escaping @Sendable (End) -> Void) { self.complete = complete }

        func fileOutput(_ output: AVCaptureFileOutput, didFinishRecordingTo url: URL,
                        from connections: [AVCaptureConnection], error: Error?) {
            complete(End(error: error))
        }
    }
}
