import AppKit
import Observation
import ServiceManagement

@MainActor
protocol LoginService {
    var status: SMAppService.Status { get }
    func register() throws
    func unregister() throws
}

extension SMAppService: LoginService {}

@Observable @MainActor
final class LoginItem {
    private let service: any LoginService
    private(set) var status: SMAppService.Status
    private(set) var error: String?

    init(service: any LoginService = SMAppService.mainApp) {
        self.service = service
        status = service.status
    }

    var enabled: Bool { status == .enabled }

    // Remember only that the choice was offered. macOS owns the actual setting.
    func configureOnFirstLaunch(defaults: UserDefaults = .standard, choose: () -> Bool,
                                approvalRequired: () -> Void) {
        let key = "didChooseOpenAtLogin"
        guard !defaults.bool(forKey: key) else { return }
        defaults.set(true, forKey: key)
        guard status == .notRegistered || status == .notFound else { return }
        guard choose() else { return }
        setEnabled(true)
        if status == .requiresApproval { approvalRequired() }
    }

    static func welcomeAlert() -> NSAlert {
        let alert = NSAlert()
        alert.messageText = "Welcome to Murmur"
        alert.informativeText = "Start Murmur when you log in to your Mac so Fn is ready for dictation. You can change this from the menu bar."
        let checkbox = NSButton(checkboxWithTitle: "Open at Login", target: nil, action: nil)
        checkbox.state = .on
        checkbox.sizeToFit()
        alert.accessoryView = checkbox
        alert.addButton(withTitle: "Continue")
        return alert
    }

    func setEnabled(_ requested: Bool) {
        error = nil
        status = service.status
        guard enabled != requested, status != .requiresApproval else { return }
        do {
            if requested {
                try service.register()
            } else {
                try service.unregister()
            }
        } catch {
            self.error = error.localizedDescription
        }
        status = service.status
        if enabled == requested || status == .requiresApproval {
            error = nil
        } else if error == nil {
            error = "macOS didn’t change this setting."
        }
    }
}
