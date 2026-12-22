import Foundation
import Testing
import UIKit

@testable import AIDR
@testable import AIDRKit

@MainActor
final class PushReader {
  var prefs = ReaderPrefs()
  var now = Date(timeIntervalSince1970: 1_800_000_000)
}

struct InstallIDTests {
  @Test func theIdIsStableUntilReset() throws {
    let id = InstallID(service: "oneni.aidr.tests." + UUID().uuidString)
    defer { try? id.reset() }
    let first = try id.current()
    #expect(first.wholeMatch(of: /[0-9a-f-]{36}/) != nil)
    #expect(try id.current() == first)
    try id.reset()
    #expect(try id.current() != first)
    try id.reset()
    try id.reset()
  }
}

@MainActor
struct PushRegistrarTests {
  static let token = Data((0..<32).map { UInt8($0) })
  static let hexToken = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"

  let defaults: UserDefaults
  let reader = PushReader()
  let installID = InstallID(service: "oneni.aidr.tests." + UUID().uuidString)

  init() {
    defaults = UserDefaults(suiteName: UUID().uuidString)!
    defaults.set(true, forKey: SettingsKey.notifyEnabled)
    reader.prefs.language = .en
  }

  private func registrar(_ server: StubServer) -> PushRegistrar {
    PushRegistrar(
      api: server.client(), defaults: defaults, installID: installID, prefs: { reader.prefs }, now: { reader.now })
  }

  private static func server(sending: [String] = ["trending"]) -> StubServer {
    StubServer { request in
      guard request.httpMethod == "PUT" else { return Reply(status: 204) }
      return Reply(body: try! JSONEncoder().encode(["sending": sending]))
    }
  }

  private static func body(_ request: URLRequest) throws -> [String: Any] {
    var data = request.httpBody ?? Data()
    if let stream = request.httpBodyStream {
      stream.open()
      defer { stream.close() }
      var buffer = [UInt8](repeating: 0, count: 4096)
      while case let count = stream.read(&buffer, maxLength: buffer.count), count > 0 { data.append(buffer, count: count) }
    }
    return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
  }

  private func methods(_ server: StubServer) -> [String?] { server.requests.map(\.httpMethod) }

  @Test func oneAnonymousPutCarriesTheReadersChoices() async throws {
    let server = Self.server()
    let sut = registrar(server)
    await sut.received(token: Self.token)
    let request = try #require(server.requests.first)
    #expect(request.httpMethod == "PUT")
    #expect(request.url?.path == "/api/push/devices")
    #expect(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
    #expect(request.value(forHTTPHeaderField: "Authorization") == nil)
    let body = try Self.body(request)
    #expect(Set(body.keys) == ["install_id", "token", "env", "lang", "kinds", "topics", "tz", "app_version"])
    #expect(try body["install_id"] as? String == installID.current())
    #expect(body["token"] as? String == Self.hexToken)
    #expect(body["env"] as? String == "sandbox", "the tests are a Debug build")
    #expect(body["lang"] as? String == "en")
    #expect(body["kinds"] as? [String] == ["trending"])
    #expect(body["topics"] as? [String] == [])
    #expect(body["tz"] as? String == TimeZone.current.identifier)
    #expect(body["app_version"] as? String == "ios/0.1.0+1")
    #expect(PushRegistrar.serverSends("trending", defaults: defaults))
    #expect(!PushRegistrar.serverSends("edition", defaults: defaults))
    #expect(!defaults.dictionaryRepresentation().values.contains { "\($0)".contains(Self.hexToken) }, "the token is not saved")

    await sut.received(token: Self.token)
    #expect(server.requests.count == 1, "nothing changed")
  }

  @Test func aChangeOrADayLaterSendsItAgain() async throws {
    let server = Self.server()
    let sut = registrar(server)
    await sut.received(token: Self.token)
    reader.prefs.language = .vi
    await sut.sync()
    #expect(server.requests.count == 2)
    #expect(try Self.body(server.requests[1])["lang"] as? String == "vi")
    reader.now += PushRegistrar.renewAfter - 1
    await sut.sync()
    #expect(server.requests.count == 2)
    reader.now += 1
    await sut.sync()
    #expect(server.requests.count == 3)
  }

  @Test func topicsAreSentOnlyWhileTheyFilterAndNeverPastTheServersLimit() async throws {
    let server = Self.server()
    let sut = registrar(server)
    reader.prefs.interests = [.policy, .chips]
    await sut.received(token: Self.token)
    #expect(try Self.body(server.requests[0])["topics"] as? [String] == [])
    reader.prefs.onlyMyTopics = true
    await sut.sync()
    #expect(try Self.body(server.requests[1])["topics"] as? [String] == ["chips", "policy"])
    reader.prefs.interests = Set(ReaderInterest.allCases)
    await sut.sync()
    #expect(try Self.body(server.requests[2])["topics"] as? [String] == [])
  }

  @Test func trendingOffStaysRegisteredForTheSilentRefresh() async throws {
    let server = Self.server(sending: [])
    let sut = registrar(server)
    defaults.set(false, forKey: SettingsKey.notifyTrending)
    await sut.received(token: Self.token)
    #expect(methods(server) == ["PUT"])
    #expect(try Self.body(server.requests[0])["kinds"] as? [String] == [])
    #expect(!PushRegistrar.serverSends("trending", defaults: defaults))
  }

  @Test func hoursOrWeekdaysKeepTrendingLocal() async throws {
    let server = Self.server(sending: [])
    let sut = registrar(server)
    defaults.set(NotifyHours.evening.rawValue, forKey: SettingsKey.notifyHours)
    await sut.received(token: Self.token)
    #expect(try Self.body(server.requests[0])["kinds"] as? [String] == [])
    defaults.set(NotifyHours.anytime.rawValue, forKey: SettingsKey.notifyHours)
    await sut.sync()
    #expect(try Self.body(server.requests[1])["kinds"] as? [String] == ["trending"])
    defaults.set(true, forKey: SettingsKey.notifyWeekdays)
    await sut.sync()
    #expect(try Self.body(server.requests[2])["kinds"] as? [String] == [])
  }

  @Test func theMainSwitchOffWithdrawsOnceAndForgetsTheId() async throws {
    let server = Self.server()
    let sut = registrar(server)
    await sut.received(token: Self.token)
    let id = try installID.current()
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    #expect(!PushRegistrar.serverSends("trending", defaults: defaults))
    await sut.sync()
    await sut.sync()
    #expect(methods(server) == ["PUT", "DELETE"])
    let body = try Self.body(server.requests[1])
    #expect(Array(body.keys) == ["install_id"])
    #expect(body["install_id"] as? String == id)
    #expect(try installID.current() != id)
    #expect(defaults.string(forKey: SettingsKey.pushSending) == nil)
  }

  @Test func aReaderWhoNeverTurnedItOnSendsNothing() async {
    let server = Self.server()
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    await registrar(server).sync()
    #expect(server.requests.isEmpty)
  }

  @Test func aFailedPutIsRetriedAndCanStillBeWithdrawn() async throws {
    let server = StubServer { request in Reply(status: request.httpMethod == "PUT" ? 400 : 204) }
    let sut = registrar(server)
    await sut.received(token: Self.token)
    #expect(!PushRegistrar.serverSends("trending", defaults: defaults))
    await sut.sync()
    #expect(methods(server) == ["PUT", "PUT"])
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    await sut.sync()
    #expect(methods(server) == ["PUT", "PUT", "DELETE"], "the server may have stored it")
  }

  @Test func aFailedDeleteIsRetriedWithTheSameId() async throws {
    let server = StubServer { request in
      request.httpMethod == "PUT" ? Reply(body: Data(#"{"sending":[]}"#.utf8)) : Reply(status: 429)
    }
    let sut = registrar(server)
    await sut.received(token: Self.token)
    let id = try installID.current()
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    await sut.sync()
    await sut.sync()
    #expect(methods(server) == ["PUT", "DELETE", "DELETE"])
    #expect(try Self.body(server.requests[2])["install_id"] as? String == id)
  }

  @Test func turningItOffDuringAPutStillWithdraws() async throws {
    let release = DispatchSemaphore(value: 0)
    let server = StubServer { request in
      guard request.httpMethod == "PUT" else { return Reply(status: 204) }
      _ = release.wait(timeout: .now() + 20)
      return Reply(body: Data(#"{"sending":["trending"]}"#.utf8))
    }
    let sut = registrar(server)
    let put = Task { await sut.received(token: Self.token) }
    while server.requests.isEmpty { try await Task.sleep(for: .milliseconds(10)) }
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    await sut.sync()
    release.signal()
    await put.value
    #expect(methods(server) == ["PUT", "DELETE"])
  }

  // MARK: The app side

  @Test func theDelegateReceivesTokensAndSilentPushes() {
    let delegate = PushAppDelegate()
    for name in [
      "application:didRegisterForRemoteNotificationsWithDeviceToken:",
      "application:didFailToRegisterForRemoteNotificationsWithError:",
      "application:didReceiveRemoteNotification:fetchCompletionHandler:",
    ] {
      #expect(delegate.responds(to: NSSelectorFromString(name)), "\(name)")
    }
    let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]
    #expect(modes == ["fetch", "remote-notification"])
  }

  @Test func onlyARefreshPushStartsARefresh() async {
    let result = await PushAppDelegate().application(.shared, didReceiveRemoteNotification: ["kind": "trending"])
    #expect(result == .noData)
  }
}
