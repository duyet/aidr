@testable import AIDRKit
import Foundation
import Testing

/// The app sends anonymous counts only when the reader allows it. These tests
/// pin the promises the privacy label rests on: a random id made once and
/// deleted on opt-out, nothing sent when off or in a debug build, batch caps,
/// and enum-only params that match the Worker's allowlist.
struct AnalyticsClientTests {
  private static func defaults() -> UserDefaults {
    UserDefaults(suiteName: "analytics-" + UUID().uuidString)!
  }

  private func client(_ defaults: UserDefaults, server: StubServer, sending: Bool = true) -> AnalyticsClient {
    AnalyticsClient(api: server.client(), defaults: defaults, sending: sending)
  }

  private func ok() -> StubServer { StubServer { _ in .init(status: 204) } }

  private func body(_ request: URLRequest) throws -> [String: Any] {
    // URLProtocol hands the body over as a stream, not as httpBody.
    var data = request.httpBody ?? Data()
    if data.isEmpty, let stream = request.httpBodyStream {
      stream.open()
      defer { stream.close() }
      var buffer = [UInt8](repeating: 0, count: 4096)
      while stream.hasBytesAvailable {
        let n = stream.read(&buffer, maxLength: buffer.count)
        if n <= 0 { break }
        data.append(buffer, count: n)
      }
    }
    try #require(!data.isEmpty)
    let object = try JSONSerialization.jsonObject(with: data)
    return try #require(object as? [String: Any])
  }

  @Test func theIdIsARandomUUIDMadeOnceAndKept() throws {
    let defaults = Self.defaults()
    let server = ok()
    _ = client(defaults, server: server)
    let first = try #require(defaults.string(forKey: AnalyticsClient.idKey))
    #expect(UUID(uuidString: first) != nil)
    _ = client(defaults, server: server)
    #expect(defaults.string(forKey: AnalyticsClient.idKey) == first)
  }

  @Test func optingOutDeletesTheIdAndTheQueueAndOptingInMakesANewId() throws {
    let defaults = Self.defaults()
    let analytics = client(defaults, server: ok())
    let first = try #require(defaults.string(forKey: AnalyticsClient.idKey))
    analytics.track(.readOriginal)
    analytics.setEnabled(false)
    #expect(defaults.string(forKey: AnalyticsClient.idKey) == nil)
    #expect(analytics.queued.isEmpty)
    analytics.setEnabled(true)
    let second = try #require(defaults.string(forKey: AnalyticsClient.idKey))
    #expect(second != first)
  }

  @Test func nothingIsQueuedOrSentWhileTheSwitchIsOff() async {
    let server = ok()
    let analytics = client(Self.defaults(), server: server)
    analytics.setEnabled(false)
    analytics.track(.readOriginal)
    await analytics.flush()
    #expect(analytics.queued.isEmpty)
    #expect(server.requests.isEmpty)
  }

  @Test func aBuildThatDoesNotSendMakesNoIdAndNoRequest() async {
    let defaults = Self.defaults()
    let server = ok()
    let analytics = client(defaults, server: server, sending: false)
    analytics.track(.readOriginal)
    await analytics.flush()
    #expect(defaults.string(forKey: AnalyticsClient.idKey) == nil)
    #expect(analytics.queued.isEmpty)
    #expect(server.requests.isEmpty)
  }

  @Test func anOfflineClientSendsNothing() async {
    let server = ok()
    let api = APIClient(
      base: server.base, session: server.session, identity: ClientIdentity(version: "0.1.0", build: "1", osVersion: "26.5"),
      offline: true, seen: nil)
    let analytics = AnalyticsClient(api: api, defaults: Self.defaults(), sending: true)
    analytics.track(.readOriginal)
    await analytics.flush()
    #expect(server.requests.isEmpty)
  }

  @Test func theQueueKeepsTheNewest50() {
    let analytics = client(Self.defaults(), server: ok())
    for _ in 0..<60 { analytics.track(.readOriginal) }
    analytics.track(.share(.link))
    #expect(analytics.queued.count == AnalyticsClient.maxQueue)
    #expect(analytics.queued.last == .share(.link))
  }

  @Test func aFlushSendsBatchesOfAtMost20() async throws {
    let server = ok()
    let analytics = client(Self.defaults(), server: server)
    for _ in 0..<45 { analytics.track(.openAidrPage) }
    await analytics.flush()
    let counts = try server.requests.map { request in
      let events = try body(request)["events"] as? [Any]
      return try #require(events).count
    }
    #expect(counts == [20, 20, 5])
    #expect(analytics.queued.isEmpty)
  }

  @Test func theRequestCarriesTheClientHeaderTheIdAndNoSeenMark() async throws {
    let server = ok()
    let defaults = Self.defaults()
    let analytics = client(defaults, server: server)
    analytics.track(.like(.up))
    await analytics.flush()
    let request = try #require(server.requests.first)
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path == "/api/e")
    #expect(request.value(forHTTPHeaderField: ClientIdentity.headerName) == "ios/0.1.0+1")
    #expect(request.value(forHTTPHeaderField: SeenMarker.headerName) == nil)
    let json = try body(request)
    #expect(json["id"] as? String == defaults.string(forKey: AnalyticsClient.idKey))
    let event = try #require((json["events"] as? [[String: Any]])?.first)
    #expect(event["name"] as? String == "like")
    #expect(event["params"] as? [String: String] == ["dir": "up"])
  }

  @Test func aFailedBatchIsDroppedAndNotRetried() async {
    let server = StubServer { _ in .init(status: 500) }
    let analytics = client(Self.defaults(), server: server)
    for _ in 0..<45 { analytics.track(.openAidrPage) }
    await analytics.flush()
    #expect(server.requests.count == 1)
    #expect(analytics.queued.isEmpty)
  }

  @Test func theFirstOpenIsColdAndTheNextOnesWarm() {
    let analytics = client(Self.defaults(), server: ok())
    analytics.opened()
    analytics.opened()
    #expect(analytics.queued == [.appOpen(.cold), .appOpen(.warm)])
  }

  /// The Worker drops a name or value it does not list, so a Swift value that
  /// is missing there is lost without a sound. This pins the two lists together
  /// from this side; `ios-events.test.ts` pins the Worker's list to this file.
  @Test func everyEventTheAppCanBuildIsInTheVocabulary() throws {
    let all: [AnalyticsEvent] =
      AnalyticsEvent.Launch.allCases.map(AnalyticsEvent.appOpen)
      + AnalyticsEvent.Surface.allCases.map(AnalyticsEvent.storyOpen)
      + [.readOriginal, .openAidrPage]
      + AnalyticsEvent.ShareKind.allCases.map(AnalyticsEvent.share)
      + AnalyticsEvent.LikeDirection.allCases.map(AnalyticsEvent.like)
      + [Lang.en, Lang.vi].map { AnalyticsEvent.languageSwitch(to: $0) }
      + AnalyticsEvent.NotifyKind.allCases.flatMap { kind in [true, false].map { AnalyticsEvent.notifyToggle(kind, on: $0) } }
      + AnalyticsEvent.SignInStep.allCases.map(AnalyticsEvent.signIn)
    for event in all {
      let allowed = try #require(AnalyticsVocabulary.events[event.name], "\(event.name) is not in the vocabulary")
      #expect(Set(event.params.keys) == Set(allowed.keys))
      for (key, value) in event.params { #expect(allowed[key]?.contains(value) == true, "\(event.name).\(key)=\(value)") }
    }
    // And no vocabulary value is unreachable from the typed API.
    var reached: [String: [String: Set<String>]] = [:]
    for event in all { for (k, v) in event.params { reached[event.name, default: [:]][k, default: []].insert(v) } }
    for (name, params) in AnalyticsVocabulary.events {
      for (key, values) in params { #expect(reached[name]?[key] == Set(values), "\(name).\(key)") }
    }
  }
}
