import Foundation
import Testing
@testable import Murmur

@Test(arguments: Model.allCases)
func multipartUpload(model: Model) throws {
    let audio = Data([0, 1, 0xff, 0x80, 13, 10])
    let request = try Transcription.request(audio: audio, key: "test-only", model: model)
    #expect(request.url?.absoluteString == "https://api.openai.com/v1/audio/transcriptions")
    #expect(request.httpMethod == "POST")
    #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer test-only")
    let type = try #require(request.value(forHTTPHeaderField: "Content-Type"))
    let prefix = "multipart/form-data; boundary="
    #expect(type.hasPrefix(prefix))
    let boundary = type.dropFirst(prefix.count)
    var expected = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n\(model.rawValue)\r\n".utf8)
    expected.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
    expected.append(audio)
    expected.append(Data("\r\n--\(boundary)--\r\n".utf8))
    #expect(request.httpBody == expected)
}

@Test func rejectsInvalidAudioBeforeUpload() {
    #expect(throws: DictationError.noAudio) {
        try Transcription.request(audio: Data(), key: "fake", model: .transcribe)
    }
    #expect(throws: DictationError.tooLarge) {
        try Transcription.request(audio: Data(count: 25_000_001), key: "fake", model: .transcribe)
    }
}

@Test func preservesPunctuationAndLanguages() throws {
    let data = Data(#"{"text":"  Hello,\nमुंबई!  ","languages":["en","hi"]}"#.utf8)
    let text = try Transcription.decode(data, status: 200)
    #expect(text == "Hello,\nमुंबई!")
}

@Test func neverPastesErrorsOrEmptyText() {
    #expect(throws: DictationError.emptyResult) {
        try Transcription.decode(Data(#"{"text":"   "}"#.utf8), status: 200)
    }
    #expect(throws: DictationError.invalidResponse) {
        try Transcription.decode(Data("invalid".utf8), status: 200)
    }
    for status in [401, 403, 429, 500] {
        #expect(throws: DictationError.http(status)) {
            try Transcription.decode(Data(#"{"text":"error"}"#.utf8), status: status)
        }
    }
}
