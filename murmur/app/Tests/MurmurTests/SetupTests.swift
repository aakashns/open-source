import AVFoundation
import Testing
@testable import Murmur

@Test @MainActor func readyRequiresStoredAPIKeyAndExplicitPermission() {
    for allowed in [false, true] {
        let setup = Setup(allowOpenAI: allowed)
        setup.microphone = .authorized
        setup.accessibility = true
        setup.listening = true
        #expect(!setup.ready)
        #expect(!setup.connected)
        setup.hasKey = true
        #expect(setup.connected == allowed)
        #expect(setup.ready == allowed)
        setup.accessibility = false
        #expect(!setup.ready)
        setup.accessibility = true
        setup.listening = false
        #expect(!setup.ready)
        setup.listening = true
        setup.microphone = .denied
        #expect(!setup.ready)
    }
}

@Test @MainActor func accessibilityBeforeOptionalInputMonitoring() {
    let setup = Setup(allowOpenAI: true)
    setup.hasKey = true
    setup.microphone = .notDetermined
    setup.accessibility = false
    setup.listening = false
    #expect(setup.nextPermission == .microphone)
    setup.microphone = .denied
    #expect(setup.nextPermission == .microphone)
    setup.microphone = .authorized
    #expect(setup.nextPermission == .accessibility)
    // Listening alone cannot post a paste or Return.
    setup.listening = true
    #expect(setup.nextPermission == .accessibility)
    setup.accessibility = true
    #expect(setup.nextPermission == nil)
    #expect(setup.ready)
    // On a Mac where posting doesn't include listening, show the fallback.
    setup.listening = false
    #expect(setup.nextPermission == .input)
    #expect(!setup.ready)
    setup.listening = true
    #expect(setup.ready)
}

@Test @MainActor func dragOffersRunningBundleAsFileURL() async throws {
    let provider = PermissionGuide.appProvider()
    let type = "public.file-url"
    #expect(provider.hasItemConformingToTypeIdentifier(type))
    let data: Data = try await withCheckedThrowingContinuation { continuation in
        provider.loadDataRepresentation(forTypeIdentifier: type) { data, error in
            if let data { continuation.resume(returning: data) }
            else { continuation.resume(throwing: error ?? CocoaError(.fileReadUnknown)) }
        }
    }
    let url = try #require(URL(dataRepresentation: data, relativeTo: nil))
    #expect(url.isFileURL)
    #expect(url == Bundle.main.bundleURL)
}

@Test @MainActor func popoverRequiresAValidMenuBarAnchor() {
    let display = CGRect(x: -1440, y: -200, width: 1440, height: 900)
    func valid(_ x: CGFloat, _ y: CGFloat) -> Bool {
        App.validAnchor(CGRect(x: x, y: y, width: 24, height: 24), screen: display, thickness: 24)
    }
    #expect(valid(-410, 676))
    #expect(!valid(-410, -200))
    #expect(!valid(0, 0))
    #expect(!valid(410, 676))
    #expect(!App.validAnchor(.zero, screen: display, thickness: 24))
}
