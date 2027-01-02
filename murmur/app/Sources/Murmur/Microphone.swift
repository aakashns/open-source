import AVFoundation

struct Microphone: Identifiable, Equatable {
    let id: String
    let name: String

    static let preference = "microphoneID"
    static let system = Microphone(id: "", name: "System Default")

    static var available: [Microphone] {
        let discovery = AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone], mediaType: .audio,
                                                        position: .unspecified)
        return discovery.devices.map { Microphone(id: $0.uniqueID, name: $0.localizedName) }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    // A disconnected microphone stays selected. Never silently record from a different input.
    static func selected(_ id: String, in devices: [Microphone]) -> Microphone? {
        id == system.id ? system : devices.first { $0.id == id }
    }

    static func input(id: String) throws -> AVCaptureDevice {
        let device = id == system.id ? AVCaptureDevice.default(for: .audio) : AVCaptureDevice(uniqueID: id)
        guard let device, device.isConnected, device.hasMediaType(.audio) else {
            throw DictationError.microphoneUnavailable
        }
        return device
    }
}
