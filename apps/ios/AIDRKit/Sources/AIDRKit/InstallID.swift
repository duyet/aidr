import Foundation
import Security

/// A random id for this install's push registration. It lives in the Keychain so a
/// background launch can read it and a backup never copies it to another iPhone.
public struct InstallID: Sendable {
  public struct KeychainError: Error, Equatable {
    public let status: OSStatus
  }

  let service: String

  public init(service: String = "oneni.aidr.app.push") { self.service = service }

  public func current() throws -> String {
    if let saved = try read() { return saved }
    let id = UUID().uuidString.lowercased()
    var item = query
    item[kSecValueData] = Data(id.utf8)
    item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    let status = SecItemAdd(item as CFDictionary, nil)
    guard status == errSecSuccess else { throw KeychainError(status: status) }
    return id
  }

  public func reset() throws {
    let status = SecItemDelete(query as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw KeychainError(status: status) }
  }

  private var query: [CFString: Any] {
    [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: "install-id"]
  }

  /// `nil` only when there is no id. A locked Keychain throws, so it never makes a second one.
  private func read() throws -> String? {
    var search = query
    search[kSecReturnData] = true
    search[kSecMatchLimit] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(search as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else { throw KeychainError(status: status) }
    return String(data: data, encoding: .utf8)
  }
}
