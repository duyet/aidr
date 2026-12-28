@testable import AIDRKit
import Foundation
import Testing

struct ABTestTests {
  private static func defaults() -> UserDefaults {
    UserDefaults(suiteName: "ab-" + UUID().uuidString)!
  }

  private func client(_ defaults: UserDefaults, sending: Bool = true) -> AnalyticsClient {
    AnalyticsClient(api: StubServer { _ in .init(status: 204) }.client(), defaults: defaults, sending: sending)
  }

  @Test func theDrawnVersionIsKept() {
    let defaults = Self.defaults()
    let first = client(defaults).abVariant(.sentence)
    for _ in 0..<20 { #expect(client(defaults).abVariant(.sentence) == first) }
  }

  @Test func aBuildThatSendsNothingAndAnOptedOutReaderDrawAndCountNothing() {
    let debug = Self.defaults()
    let silent = client(debug, sending: false)
    let off = Self.defaults()
    off.set(false, forKey: AnalyticsClient.enabledKey)
    for (analytics, defaults) in [(silent, debug), (client(off), off)] {
      #expect(analytics.abVariant(.sentence) == .a)
      analytics.abSeen(.sentence)
      #expect(defaults.string(forKey: "aidr.ab.ios_sentence") == nil)
      #expect(!defaults.bool(forKey: "aidr.ab.ios_sentence.seen"))
    }
  }

  @Test func theGoalCountsOnlyAfterTheSpotWasSeen() {
    let defaults = Self.defaults()
    let analytics = client(defaults)
    analytics.abReached(.story)
    #expect(!defaults.bool(forKey: "aidr.ab.ios_sentence.goal"))
    analytics.abSeen(.sentence)
    analytics.abReached(.story)
    #expect(defaults.bool(forKey: "aidr.ab.ios_sentence.goal"))
  }

  @Test func theCountCarriesNoId() throws {
    let defaults = Self.defaults()
    let request = try #require(client(defaults).abRequest(.sentence, "seen"))
    #expect(request.url?.path == "/api/ab")
    let body = try JSONSerialization.jsonObject(with: try #require(request.httpBody)) as? [String: String]
    #expect(body.map { Set($0.keys) } == ["test", "variant", "event"])
  }
}
