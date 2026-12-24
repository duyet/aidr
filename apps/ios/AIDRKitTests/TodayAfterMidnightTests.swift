import AIDRKit
import Foundation
import Testing

struct TodayAfterMidnightTests {
  private static func story(_ id: String, category: String, tags: [String] = []) -> [String: Any] {
    ["id": id, "url": "https://www.example.com/\(id)", "title": "Story \(id)", "category": category, "tags": tags]
  }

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

  @Test func everyTopicIsOfferedTodaysFirstAndTheRestBehindMoreTopics() throws {
    let feed = try Self.feed()
    let counts = TodayStories.interestCounts(TodayStories.scope(feed, lang: .en))
    let busy = ReaderInterest.allCases.filter { (counts[$0] ?? 0) > 0 }
    let quiet = ReaderInterest.allCases.filter { (counts[$0] ?? 0) == 0 }
    let offer = TodayStories.offeredInterests(counts, followed: [])
    #expect(offer.shown == busy, "the topics with a story come first, in the table's order")
    #expect(offer.more == quiet, "a topic with no story today is still a choice, one tap away")
    #expect(Set(offer.shown + offer.more) == Set(ReaderInterest.allCases))

    let followed = try #require(quiet.first)
    let kept = TodayStories.offeredInterests(counts, followed: [followed])
    #expect(kept.shown == busy + [followed], "a followed topic never hides behind More topics")
    #expect(kept.more == quiet.filter { $0 != followed })

    #expect(
      TodayStories.offeredInterests([:], followed: []) == InterestOffer(shown: ReaderInterest.allCases, more: []),
      "with no story on the page there is nothing to fold away")
  }

  private static func filter(
    _ feed: Feed, interests: Set<ReaderInterest> = [], only: Set<ReaderInterest> = [], tag: String? = nil,
    hidden: Set<String> = []
  ) -> TodayFilter {
    TodayFilter(feed: feed, lang: .en, bilingual: false, interests: interests, only: only, tag: tag, hidden: hidden)
  }

  @Test func followingATopicAndKeepingOnlyItShowsExactlyItsCount() throws {
    let feed = try Self.feed()
    let all = Self.filter(feed)
    #expect(all.counts[.models] == 3, "the chip on the sheet")
    let kept = Self.filter(feed, interests: [.models], only: [.models])
    #expect(kept.ranked.count == 3, "Only my topics shows what the chip counted")
    #expect(kept.onTopics == 3)
    #expect(!kept.noTopicMatch, "the list never says there is nothing on the reader's topics")
    #expect(kept.ranked.allSatisfy { ReaderInterest.models.matches($0.item) })

    for interest in ReaderInterest.allCases {
      let filter = Self.filter(feed, interests: [interest], only: [interest])
      #expect(filter.ranked.count == all.counts[interest], "\(interest) chip count equals the list")
      #expect(filter.onTopics == all.counts[interest], "\(interest) header count equals the list")
    }

    let two = Self.filter(feed, interests: [.models, .agents], only: [.models, .agents])
    #expect(two.ranked.count == two.onTopics)
    #expect(two.ranked.count > 3)
  }

  @Test func theHeaderCountsTheScopeTheListsAndTheChipsRead() throws {
    let feed = try Self.feed()
    let filter = Self.filter(feed, interests: [.models], only: [.models])
    let scope = TodayStories.scope(feed, lang: .en)
    #expect(filter.stories.map(\.id) == scope.map(\.id))
    #expect(filter.stories.count == 18, "the day's 5 and the brief's 13")
    #expect(filter.day.count == 5, "the day's own list still ranks on its own")
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    let header = TodayFormat.summary(
      count: filter.stories.count, onTopics: filter.onTopicsToday, inBrief: 13, updatedAt: nil, now: now, lang: .en)
    #expect(header == "18 stories · 3 on your topics · 13 in the brief")
  }

  @Test func olderStoriesJoinTheListButNotTheHeadersCount() throws {
    let feed = try Self.feed()
    let older = try #require(feed.days.last?.items.filter { $0.id.hasPrefix("u") })
    let filter = TodayFilter(
      feed: feed, lang: .en, bilingual: false, interests: [.models], only: [.models], tag: nil, hidden: [], extra: older)
    #expect(filter.ranked.count == 5, "the list goes on with yesterday's two")
    #expect(filter.onTopics == 5)
    #expect(filter.onTopicsToday == 3, "the header counts them out of the day's 18")
  }

  @Test func aHiddenStoryLeavesTheChipsTheCountsAndTheListTogether() throws {
    let feed = try Self.feed()
    let filter = Self.filter(feed, interests: [.models], only: [.models], hidden: ["b1"])
    #expect(filter.counts[.models] == 2)
    #expect(filter.ranked.count == 2)
    #expect(filter.onTopics == 2)
    #expect(filter.stories.count == 17)
    #expect(filter.tags == [TodayChip(name: "nvidia", count: 2), TodayChip(name: "gpt", count: 3)])
  }

  @Test func aTagKeepsTheScopeStoriesThatCarryIt() throws {
    let feed = try Self.feed()
    let chip = try #require(Self.filter(feed).tags.first(where: { $0.name == "nvidia" }))
    let tagged = Self.filter(feed, tag: "nvidia")
    #expect(tagged.tag == "nvidia")
    #expect(tagged.ranked.count == chip.count, "the tag's count is what the tag shows")
    let lonely = Self.filter(feed, tag: "lonely")
    #expect(lonely.tag == nil, "a tag left off the sheet does not narrow the page")
    #expect(lonely.ranked.count == 18)
  }
}
