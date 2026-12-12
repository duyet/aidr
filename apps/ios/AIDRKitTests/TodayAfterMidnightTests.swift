import AIDRKit
import Foundation
import Testing

/// Owner's TestFlight note, build 502: just after midnight in the audience
/// zone the new day holds a handful of stories while the brief still cites
/// yesterday's. The display sheet showed "5 stories today", four topics and
/// no trending tag, over a brief of 13 stories. Topics and tag chips count
/// what the page puts in front of the reader: the day and the brief.
struct TodayAfterMidnightTests {
  private static func story(_ id: String, category: String, tags: [String] = []) -> [String: Any] {
    ["id": id, "url": "https://www.example.com/\(id)", "title": "Story \(id)", "category": category, "tags": tags]
  }

  /// 5 stories on the new day; a 13-bullet brief over yesterday's; three more
  /// of yesterday's stories the brief does not cite.
  private static func feed() throws -> Feed {
    let today = [
      story("t1", category: "Chips", tags: ["gpt"]),
      story("t2", category: "Industry"), story("t3", category: "Industry"),
      story("t4", category: "Regulation"), story("t5", category: "Regulation"),
    ]
    let cited: [[String: Any]] = [
      story("b1", category: "Models", tags: ["nvidia"]), story("b2", category: "Models", tags: ["nvidia"]),
      story("b3", category: "Models", tags: ["nvidia"]), story("b4", category: "Agents", tags: ["gpt"]),
      story("b5", category: "Agents", tags: ["gpt"]), story("b6", category: "Products", tags: ["lonely"]),
      story("b7", category: "Products"), story("b8", category: "Research"), story("b9", category: "Research"),
      story("b10", category: "Open Source"), story("b11", category: "Chips"), story("b12", category: "Industry"),
      story("b13", category: "Industry"),
    ]
    let uncited = [
      story("u1", category: "Models"), story("u2", category: "Models"), story("u3", category: "Funding"),
    ]
    let bullets: [[String: Any]] = (1...13).map { ["text": "Bullet about b\($0)", "item_ids": ["b\($0)"]] as [String: Any] }
    let tldr: [String: Any] = ["date": "2026-12-13", "bullets_en": bullets, "bullets_vi": [[String: Any]]()]
    let newDay: [String: Any] = ["date": "2026-12-13", "items": today]
    let yesterday: [String: Any] = ["date": "2026-12-12", "items": cited + uncited]
    let trending: [[String: Any]] = [
      ["tag": "nvidia", "count": 14], ["tag": "gpt", "count": 8], ["tag": "lonely", "count": 3],
    ]
    let object: [String: Any] = ["tldr": tldr, "days": [newDay, yesterday], "trending": trending]
    return try APIClient.decode(Feed.self, from: JSONSerialization.data(withJSONObject: object))
  }

  @Test func theNewDayAloneCoversFewTopicsAndNoTrendingTag() throws {
    let feed = try Self.feed()
    let day = TodayStories.today(feed, lang: .en).stories
    #expect(day.count == 5)
    let busy = TodayStories.interestCounts(day).filter { $0.value > 0 }
    #expect(Set(busy.keys) == [.chips, .business, .policy], "the sheet showed these three topics")
    #expect(TodayStories.tagChips(feed.trending, stories: day, atLeast: 2).isEmpty, "the sheet showed no trending tag")
  }

  @Test func theScopeIsTheDayAndTheStoriesTheBriefCites() throws {
    let feed = try Self.feed()
    let scope = TodayStories.scope(feed, lang: .en)
    #expect(scope.map(\.id) == ["t1", "t2", "t3", "t4", "t5"] + (1...13).map { "b\($0)" }, "the day first, then the brief's, each once")
    #expect(!scope.contains { $0.id.hasPrefix("u") }, "yesterday's stories the brief does not cite stay out")
    // A story the brief cites that is also in the day counts once.
    #expect(Set(scope.map(\.id)).count == scope.count)
  }

  @Test func topicsAndTagChipsStayPopulatedJustAfterMidnight() throws {
    let feed = try Self.feed()
    let scope = TodayStories.scope(feed, lang: .en)
    let counts = TodayStories.interestCounts(scope)
    #expect(counts[.models] == 3)
    #expect(counts[.agents] == 2)
    #expect(counts[.products] == 2)
    #expect(counts[.papers] == 2)
    #expect(counts[.openSource] == 1)
    #expect(counts[.chips] == 2)
    #expect(counts[.business] == 4)
    #expect(counts[.policy] == 2)
    #expect(counts.filter { $0.value > 0 }.count >= 8, "the sheet does not shrink to the new day's topics")
    let tags = TodayStories.tagChips(feed.trending, stories: scope, limit: 6, atLeast: 2)
    #expect(tags == [TodayChip(name: "nvidia", count: 3), TodayChip(name: "gpt", count: 3)], "a tag on one story is still left out")
  }

  @Test func everyTopicIsOfferedTheOnesWithStoriesFirst() throws {
    let feed = try Self.feed()
    let counts = TodayStories.interestCounts(TodayStories.scope(feed, lang: .en))
    let offered = TodayStories.offeredInterests(counts)
    #expect(Set(offered) == Set(ReaderInterest.allCases), "a topic with no story today is still a choice")
    #expect(offered.count == ReaderInterest.allCases.count)
    let busy = offered.prefix { (counts[$0] ?? 0) > 0 }
    #expect(busy.count == counts.values.filter { $0 > 0 }.count, "topics with a story come before the others")
    #expect(Array(busy) == ReaderInterest.allCases.filter { (counts[$0] ?? 0) > 0 }, "each group keeps the table's order")
    #expect(offered.dropFirst(busy.count).allSatisfy { (counts[$0] ?? 0) == 0 })
    // With nothing on the page every topic is still there, in table order.
    #expect(TodayStories.offeredInterests([:]) == ReaderInterest.allCases)
  }
}
