import Foundation
import Security

// Shared between the app and the NextMatch widget: the player's widget key and the last data the widget showed.
// Kept in a keychain group both can read (keychain-access-groups in each target's .entitlements).
enum WidgetStore {
    static var group: String? { Bundle.main.object(forInfoDictionaryKey: "NMKeychainGroup") as? String }
    static var serverURL: String { (Bundle.main.object(forInfoDictionaryKey: "NMWidgetURL") as? String) ?? "" }

    private static func query(_ key: String) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "nextmatch.widget", kSecAttrAccount as String: key]
        if let g = group, !g.hasPrefix("$(") { q[kSecAttrAccessGroup as String] = g }
        return q
    }
    static func set(_ key: String, _ value: Data?) {
        let q = query(key)
        SecItemDelete(q as CFDictionary)
        guard let value = value else { return }
        var add = q; add[kSecValueData as String] = value; add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }
    static func read(_ key: String) -> Data? {
        var q = query(key); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }
    static var token: String? { read("token").flatMap { String(data: $0, encoding: .utf8) } }
}
