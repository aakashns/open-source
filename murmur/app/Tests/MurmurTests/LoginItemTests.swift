import Foundation
import ServiceManagement
import Testing
@testable import Murmur

@MainActor
private final class TestLoginService: LoginService {
    var status: SMAppService.Status = .notRegistered
    var registrationStatus: SMAppService.Status = .enabled
    var fail = false
    var requests: [Bool] = []

    func register() throws {
        requests.append(true)
        if fail { throw CocoaError(.fileWriteNoPermission) }
        status = registrationStatus
    }

    func unregister() throws {
        requests.append(false)
        if fail { throw CocoaError(.fileWriteNoPermission) }
        status = .notRegistered
    }
}

@Test @MainActor func loginIsOptInAndFollowsMacOSAcrossPanelOpenings() {
    let service = TestLoginService()
    let item = LoginItem(service: service)
    #expect(!item.enabled)
    #expect(service.requests.isEmpty)
    item.setEnabled(true)
    #expect(item.enabled)
    let reopened = LoginItem(service: service)
    #expect(reopened.enabled)
    reopened.setEnabled(false)
    #expect(!reopened.enabled)
    #expect(service.requests == [true, false])

    service.status = .enabled
    #expect(LoginItem(service: service).enabled)
    service.status = .requiresApproval
    #expect(!LoginItem(service: service).enabled)
    #expect(service.requests == [true, false])
}

@Test @MainActor func loginApprovalRequiresSystemSettings() {
    let service = TestLoginService()
    service.registrationStatus = .requiresApproval
    let item = LoginItem(service: service)
    item.setEnabled(true)
    #expect(!item.enabled)
    #expect(item.status == .requiresApproval)
    #expect(item.error == nil)
    item.setEnabled(true)
    #expect(service.requests == [true])
}

@Test @MainActor func loginFailuresKeepTheActualStatusAndAllowRetry() {
    let service = TestLoginService()
    let item = LoginItem(service: service)
    service.fail = true
    item.setEnabled(true)
    #expect(!item.enabled)
    #expect(item.error != nil)
    service.fail = false
    item.setEnabled(true)
    #expect(item.enabled)
    #expect(item.error == nil)
    service.fail = true
    item.setEnabled(false)
    #expect(item.enabled)
    #expect(item.error != nil)
}

@Test @MainActor func missingLoginServiceDoesNotReportSuccess() {
    let service = TestLoginService()
    service.registrationStatus = .notFound
    let item = LoginItem(service: service)
    item.setEnabled(true)
    #expect(!item.enabled)
    #expect(item.error != nil)
}
