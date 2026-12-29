import AppKit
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

@Test @MainActor func loginFollowsMacOSAcrossPanelOpenings() {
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

@Test @MainActor func welcomeStartsChecked() throws {
    _ = NSApplication.shared
    let alert = LoginItem.welcomeAlert()
    let checkbox = try #require(alert.accessoryView as? NSButton)
    #expect(checkbox.title == "Open at Login")
    #expect(checkbox.state == .on)
    #expect(alert.buttons.first?.title == "Continue")
}

@Test @MainActor func firstLaunchRespectsTheChoiceAndNeverReenablesLogin() throws {
    for accept in [true, false] {
        let suite = UUID().uuidString
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let service = TestLoginService()
        let item = LoginItem(service: service)
        var prompts = 0
        item.configureOnFirstLaunch(defaults: defaults) {
            #expect(service.requests.isEmpty)
            prompts += 1
            return accept
        } approvalRequired: { Issue.record("Unexpected approval prompt") }
        #expect(item.enabled == accept)
        service.status = .notRegistered
        LoginItem(service: service).configureOnFirstLaunch(defaults: defaults) {
            prompts += 1
            return true
        } approvalRequired: { Issue.record("Unexpected approval prompt") }
        #expect(prompts == 1)
        #expect(service.requests == (accept ? [true] : []))
    }
}

@Test @MainActor func existingSystemChoiceSkipsWelcome() throws {
    for status in [SMAppService.Status.enabled, .requiresApproval] {
        let suite = UUID().uuidString
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let service = TestLoginService()
        service.status = status
        LoginItem(service: service).configureOnFirstLaunch(defaults: defaults) {
            Issue.record("Unexpected welcome prompt")
            return false
        } approvalRequired: { Issue.record("Unexpected approval prompt") }
        #expect(service.requests.isEmpty)
    }
}

@Test @MainActor func firstLaunchOffersApprovalOnlyForANewRegistration() throws {
    let suite = UUID().uuidString
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let service = TestLoginService()
    service.registrationStatus = .requiresApproval
    var offers = 0
    for _ in 0..<2 {
        LoginItem(service: service).configureOnFirstLaunch(defaults: defaults) {
            true
        } approvalRequired: {
            offers += 1
        }
    }
    #expect(offers == 1)
    #expect(service.requests == [true])
}
