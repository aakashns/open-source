import Foundation
import LocalAuthentication
import Security
import Testing
@testable import Murmur

@Test func privateKeychainQueriesNeverAskForAuthentication() throws {
    let group = "TEST.sh.aak.murmur"
    let store = APIKeyStore(accessGroup: group)
    #expect(store.persists)
    let query = store.query
    #expect(query[kSecUseDataProtectionKeychain as String] as? Bool == true)
    #expect(query[kSecAttrAccessGroup as String] as? String == group)
    let context = try #require(query[kSecUseAuthenticationContext as String] as? LAContext)
    #expect(context.interactionNotAllowed)
    #expect(query[kSecReturnData as String] == nil)
    let attributes = APIKeyStore.attributes(for: "test-only")
    #expect(attributes[kSecAttrAccessible as String] as? String == kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String)
    #expect(attributes[kSecValueData as String] as? Data == Data("test-only".utf8))
}

@Test func buildsWithoutAnAccessGroupKeepKeysOnlyForTheSession() throws {
    let store = APIKeyStore(accessGroup: nil)
    #expect(!store.persists)
    #expect(try !store.containsKey())
    try store.save("  test-only\n")
    #expect(try store.containsKey())
    #expect(try store.read() == "test-only")
    #expect(try APIKeyStore(accessGroup: nil).read() == nil)
    try store.save("replacement")
    for invalid in ["  ", "invalid key", "a\nb"] {
        #expect(throws: DictationError.invalidKey) { try store.save(invalid) }
    }
    #expect(try store.read() == "replacement")
    try store.remove()
    #expect(try !store.containsKey())
    #expect(try store.read() == nil)
}
