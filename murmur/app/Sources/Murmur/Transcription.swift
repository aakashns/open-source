import Foundation

enum Model: String, CaseIterable {
    case transcribe = "gpt-transcribe"
    case fourO = "gpt-4o-transcribe"
    case mini = "gpt-4o-mini-transcribe"
    case whisper = "whisper-1"

    static let preference = "transcriptionModel"
    static var selected: Model {
        Model(rawValue: UserDefaults.standard.string(forKey: preference) ?? "") ?? .transcribe
    }
}

enum DictationError: LocalizedError, Equatable {
    case microphoneUnavailable, noAudio, tooLarge, emptyResult, http(Int), invalidResponse, keychain, invalidKey

    var errorDescription: String? {
        switch self {
        case .microphoneUnavailable: "Reconnect your microphone or choose another in Murmur."
        case .noAudio: "No audio recorded. Check your microphone."
        case .tooLarge: "Recording exceeds 25 MB. Try a shorter take."
        case .emptyResult: "No speech detected. Try again."
        case .http(401): "Check your API key under OpenAI in the menu bar."
        case .http(403), .http(404): "Check the model in the menu bar panel."
        case .http(429): "Check your OpenAI quota or try again later."
        case .http(let status): "Transcription failed (HTTP \(status))."
        case .invalidResponse: "Couldn’t read the transcription."
        case .keychain: "Couldn’t access the API key in Keychain."
        case .invalidKey: "Enter a valid OpenAI API key."
        }
    }
}

struct Transcription {
    private struct Result: Decodable { let text: String }
    private static let session = URLSession(configuration: .ephemeral)

    static func request(audio: Data, key: String, model: Model) throws -> URLRequest {
        guard !audio.isEmpty else { throw DictationError.noAudio }
        guard audio.count <= 25_000_000 else { throw DictationError.tooLarge }
        let boundary = "Murmur-\(UUID().uuidString)"
        var request = URLRequest(url: URL(string: "https://api.openai.com/v1/audio/transcriptions")!)
        request.httpMethod = "POST"
        request.timeoutInterval = 120
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        func line(_ text: String) { body.append(contentsOf: (text + "\r\n").utf8) }
        line("--\(boundary)")
        line("Content-Disposition: form-data; name=\"model\"")
        line("")
        line(model.rawValue)
        line("--\(boundary)")
        line("Content-Disposition: form-data; name=\"file\"; filename=\"speech.m4a\"")
        line("Content-Type: audio/mp4")
        line("")
        body.append(audio)
        line("")
        line("--\(boundary)--")
        request.httpBody = body
        return request
    }

    static func decode(_ data: Data, status: Int) throws -> String {
        guard (200...299).contains(status) else { throw DictationError.http(status) }
        guard let result = try? JSONDecoder().decode(Result.self, from: data) else {
            throw DictationError.invalidResponse
        }
        let text = result.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw DictationError.emptyResult }
        return text
    }

    static func send(audio: Data, key: String, model: Model) async throws -> String {
        let request = try request(audio: audio, key: key, model: model)
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw DictationError.invalidResponse }
        return try decode(data, status: http.statusCode)
    }
}
