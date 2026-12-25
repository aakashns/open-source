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
