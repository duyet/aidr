import CryptoKit
import Foundation
import os

/// The body of `PUT /api/push/devices` (apps/web/worker/push/devices.ts).
struct PushDevice: Encodable, Equatable {
  /// The server refuses a registration with more topics than this.
  static let maxTopics = 12

  var installId: String
  var token: String
  var env: String
  var lang: String
  var kinds: [String]
  var topics: [String]
  var tz: String
  var appVersion: String
}

/// Keeps this iPhone's push registration on aidr.today equal to the reader's choices.
/// It is anonymous: no account and no `Authorization` header.
@MainActor
public final class PushRegistrar {
  // `seen: nil`: the open marker never travels with an identifier (AppStore/privacy.md C9).
  public static let shared = PushRegistrar(
    api: APIClient(base: DebugHooks.fixtureBase ?? APIClient.production, offline: DebugHooks.offline(), seen: nil))

  /// Sent again after a day even when nothing changed: `sending` is only as fresh as the last
  /// answer, and a stale one means a trending story shown twice or not at all.
  static let renewAfter: TimeInterval = 24 * 60 * 60
  static let path = "api/push/devices"

  private static let log = Logger(subsystem: "oneni.aidr.app", category: "push")

  #if DEBUG
  private static let environment = "sandbox"
  #else
  private static let environment = "production"
  #endif

  private let api: APIClient
  private let defaults: UserDefaults
  private let installID: InstallID
  private let prefs: @MainActor () -> ReaderPrefs
  private let now: () -> Date

  /// Whether iOS lets the app notify. Without it the registration is withdrawn, as with the switch off.
  private var isPermitted = true
  private var token: String?
  private var isSyncing = false
  private var needsSync = false

  public init(
    api: APIClient, defaults: UserDefaults = .standard, installID: InstallID = InstallID(),
    prefs: @escaping @MainActor () -> ReaderPrefs = { ReaderPrefsStore.shared.prefs },
    now: @escaping () -> Date = { Date() }
  ) {
    self.api = api
    self.defaults = defaults
    self.installID = installID
    self.prefs = prefs
    self.now = now
  }

  /// True when the server pushes this kind here, so a local banner would say it twice.
  nonisolated public static func serverSends(_ kind: String, defaults: UserDefaults = .standard) -> Bool {
    NotifyPrefs.enabled(defaults)
      && (defaults.string(forKey: SettingsKey.pushSending) ?? "").split(separator: ",").contains { $0 == kind }
  }

  public func received(token: Data) async {
    self.token = token.map { String(format: "%02x", $0) }.joined()
    await sync()
  }

  /// What iOS says about notifications. The reader can take the permission back in iOS Settings
  /// while the app's own switch stays on.
  public func permission(_ granted: Bool) async {
    isPermitted = granted
    if !granted { await sync() }
  }

  /// One request at a time. A call during a request makes the running one look again when it
  /// ends, so the last choice always wins.
  public func sync() async {
    needsSync = true
    guard !isSyncing else { return }
    isSyncing = true
    defer { isSyncing = false }
    while needsSync {
      needsSync = false
      do {
        if isPermitted, NotifyPrefs.enabled(defaults) { try await register() } else { try await withdraw() }
      } catch {
        Self.log.error("push registration not updated: \(String(describing: error), privacy: .public)")
      }
    }
  }

  private func register() async throws {
    guard let token else { return }
    let request = try api.jsonRequest("PUT", Self.path, body: registration(token: token))
    let fingerprint = SHA256.hash(data: request.httpBody ?? Data()).map { String(format: "%02x", $0) }.joined()
    let age = now().timeIntervalSince1970 - defaults.double(forKey: SettingsKey.pushSentAt)
    let isRenewal = defaults.string(forKey: SettingsKey.pushFingerprint) == fingerprint
    if isRenewal, (0..<Self.renewAfter).contains(age) { return }

    // Before the request: the server can store a registration whose answer never arrives,
    // and turning notifications off must still withdraw it.
    defaults.set(true, forKey: SettingsKey.pushRegistered)
    if !isRenewal { forgetAnswer() }
    struct Answer: Decodable { let sending: [String] }
    let answer = try APIClient.decode(Answer.self, from: try await perform(request))
    defaults.set(answer.sending.joined(separator: ","), forKey: SettingsKey.pushSending)
    defaults.set(now().timeIntervalSince1970, forKey: SettingsKey.pushSentAt)
    defaults.set(fingerprint, forKey: SettingsKey.pushFingerprint)
  }

  private func withdraw() async throws {
    token = nil
    guard defaults.bool(forKey: SettingsKey.pushRegistered) else { return }
    // Before the request: the server can delete the registration and the answer get lost. Turned
    // on again, the app must then register again, whatever it sent before.
    forgetAnswer()
    struct Body: Encodable { let installId: String }
    _ = try await perform(try api.jsonRequest("DELETE", Self.path, body: Body(installId: try installID.current())))
    defaults.removeObject(forKey: SettingsKey.pushRegistered)
    try installID.reset()
  }

  /// The last answer no longer describes what the server holds. Until the next one, a trending
  /// story is a local banner: shown twice at worst, never missed.
  private func forgetAnswer() {
    for key in [SettingsKey.pushFingerprint, SettingsKey.pushSentAt, SettingsKey.pushSending] {
      defaults.removeObject(forKey: key)
    }
  }

  private func registration(token: String) throws -> PushDevice {
    let prefs = prefs()
    let topics = ReaderInterest.allCases.filter { prefs.topicFilter.contains($0) }.map(\.rawValue)
    return PushDevice(
      installId: try installID.current(),
      token: token,
      env: Self.environment,
      lang: prefs.language.resolve().rawValue,
      kinds: kinds,
      // More than the server takes: every story, rather than losing some the reader asked for.
      topics: topics.count > PushDevice.maxTopics ? [] : topics,
      tz: TimeZone.current.identifier,
      appVersion: String(api.identity.header.prefix(32)))
  }

  /// The server does not know the reader's hours and pushes at once. With hours set, trending
  /// stays a local banner, which waits for the window.
  private var kinds: [String] {
    let window = NotifyWindow.read(defaults)
    let anyHour = window.bounds == nil && !window.weekdaysOnly
    return NotifyPrefs.trending(defaults) && anyHour ? ["trending"] : []
  }

  private func perform(_ request: URLRequest) async throws -> Data {
    let (data, response) = try await api.send(request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else { throw APIError.http(status: status) }
    return data
  }
}
