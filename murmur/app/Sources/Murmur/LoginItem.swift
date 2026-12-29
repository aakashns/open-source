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
