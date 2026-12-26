import Foundation
import LocalAuthentication
import Security

final class APIKeyStore {
    // Ad hoc builds have no private access group. Keep their key in memory
    // instead of falling back to the login Keychain or a file.
    private static var applicationID: String? {
        guard let task = SecTaskCreateFromSelf(nil) else { return nil }
        return SecTaskCopyValueForEntitlement(task, "com.apple.application-identifier" as CFString, nil) as? String
    }

    private let accessGroup: String?
    private var sessionKey: String?
    var persists: Bool { accessGroup != nil }

    init(accessGroup: String? = APIKeyStore.applicationID) {
        self.accessGroup = accessGroup
    }

    // Never query the previous login Keychain item, even for migration.
    // Its access control list can trigger a password dialog after an update.
    var query: [String: Any] {
        let context = LAContext()
        context.interactionNotAllowed = true
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "sh.aak.murmur",
            kSecAttrAccount as String: "OpenAI API key",
            kSecUseDataProtectionKeychain as String: true,
            kSecUseAuthenticationContext as String: context
        ]
        query[kSecAttrAccessGroup as String] = accessGroup
        return query
    }

    func containsKey() throws -> Bool {
        guard persists else { return sessionKey != nil }
        // Check existence at launch without retrieving the secret.
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        if status == errSecItemNotFound { return false }
        guard status == errSecSuccess else { throw DictationError.keychain }
        return true
    }

    func read() throws -> String? {
        guard persists else { return sessionKey }
        var search = query
        search[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(search as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data,
              let key = String(data: data, encoding: .utf8) else { throw DictationError.keychain }
        return key
    }

    static func attributes(for key: String) -> [String: Any] {
        [kSecValueData as String: Data(key.utf8),
         kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
    }

    func save(_ input: String) throws {
        let key = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty, key.utf8.allSatisfy({ (33...126).contains($0) }) else {
            throw DictationError.invalidKey
        }
        guard persists else {
            sessionKey = key
            return
        }
        let search = query
        let value = Self.attributes(for: key)
        var status = SecItemUpdate(search as CFDictionary, value as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(search.merging(value) { _, new in new } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw DictationError.keychain }
    }

    func remove() throws {
        guard persists else {
            sessionKey = nil
            return
        }
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw DictationError.keychain }
    }
}
