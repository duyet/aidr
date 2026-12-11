import AIDRKit
import Foundation
import Testing

struct TodayMoreTests {
  private static func story(_ id: String, category: String = "Models", vi: Bool = true) -> [String: Any] {
    var object: [String: Any] = [
      "id": id, "url": "https://example.com/\(id)", "title": "Title \(id)", "category": category, "tags": [String](),
    ]
    if vi { object["title_vi"] = "Tin \(id)" }
    return object
  }

  private static func body(_ days: [(String, [[String: Any]])], hasMore: Bool = true) throws -> Data {
    try JSONSerialization.data(
      withJSONObject: ["days": days.map { ["date": $0.0, "items": $0.1] as [String: Any] }, "hasMore": hasMore])
  }

  private static func feed(_ days: [(String, [[String: Any]])]) throws -> Feed {
    try APIClient.decode(Feed.self, from: body(days))
  }

  @Test func restKeepsRankOrderWithoutTheBrief() throws {
    let feed = try Self.feed([("2026-12-10", ["a", "b", "c", "d"].map { Self.story($0) })])
    let stories = TodayStories.today(feed, lang: .en).stories
    #expect(TodayMore.rest(stories, excluding: ["b", "d"]).map(\.id) == ["a", "c"])
  }

  @Test func earlierDaysShowEachStoryOnceInTheTopicAndLanguage() throws {
    let feed = try Self.feed([
      ("2026-12-09", [Self.story("a"), Self.story("b", category: "Funding"), Self.story("c", vi: false)]),
      ("2026-12-08", [Self.story("a"), Self.story("d")]),
    ])
    let days = TodayMore.earlier(feed.days, excluding: ["d"], lang: .vi, category: "models")
    #expect(days.map(\.date) == ["2026-12-09", "2026-12-08"])
    #expect(days.map { $0.stories.map(\.id) } == [["a"], []])
  }

  @Test func earlierDaysKeepOnlyTheReadersTopicsWhenAsked() throws {
    let feed = try Self.feed([("2026-12-09", [Self.story("a"), Self.story("b", category: "Funding")])])
    let days = TodayMore.earlier(feed.days, excluding: [], lang: .en, only: [.business])
    #expect(days.map { $0.stories.map(\.id) } == [["b"]])
  }

  @Test func theFeedsFirstAndOldestDaysAreNotWholeEarlierDays() throws {
    let feed = try Self.feed(["2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07"].map { ($0, [Self.story($0)]) })
    #expect(TodayMore.wholeDay(in: feed, before: "2026-12-10")?.date == "2026-12-09")
    #expect(TodayMore.wholeDay(in: feed, before: "2026-12-09")?.date == "2026-12-08")
    #expect(TodayMore.wholeDay(in: feed, before: "2026-12-08") == nil)
  }

  @Test func earlierDayStepsOverADayWithNoStory() async throws {
    let empty = try Self.body([])
    let found = try Self.body([("2026-12-07", [Self.story("a")])])
    let server = StubServer { request in
      .init(body: request.url?.query()?.contains("before=2026-12-09") == true ? empty : found)
    }
    let day = try await server.client().earlierDay(before: "2026-12-09")
    #expect(day?.date == "2026-12-07")
    #expect(server.requests.map { $0.url?.query() } == ["days=1&before=2026-12-09&lang=en", "days=1&before=2026-12-08&lang=en"])
  }

  /// A server that ignores `before` answers with a newer day: that is not the earlier one.
  @Test func earlierDayEndsWhenTheServerHasNothingOlder() async throws {
    let newer = try Self.body([("2026-12-10", [Self.story("a")])], hasMore: false)
    let server = StubServer { _ in .init(body: newer) }
    #expect(try await server.client().earlierDay(before: "2026-12-10") == nil)
    #expect(server.requests.count == 1)
    #expect(try await server.client().earlierDay(before: ArchiveCalendar.firstDate) == nil)
    #expect(server.requests.count == 1)
  }
}
