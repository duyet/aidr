import AIDRKit
import Foundation
import Testing

enum BriefDayFixture {
  static func bullets(_ count: Int, lang: Lang = .en) -> [ArchiveDigestBullet] {
    (1...max(count, 1)).prefix(count).map {
      ArchiveDigestBullet(rank: $0, text: "Bullet \($0) about Nvidia and 4.5% growth.", storyId: String(format: "%08x", $0))
    }
  }

  static func day(
    _ date: String, bullets count: Int = 3, total: Int = 54, lang: Lang = .en, video: Bool = false
  ) -> BriefDayData {
    let stories = bullets(count).map {
      ArchiveRankedStory(rank: $0.rank, title: "Story \($0.rank)", storyId: $0.storyId ?? "", category: "Agents")
    }
    let day = ArchiveDay(
      date: date, lang: lang, digest: bullets(count), stories: stories, listed: min(total, 100),
      moreCount: max(total - 100, 0))
    return BriefDayData(
      day: day, video: video ? BriefVideo(id: "duG9v3qmwlc", isShort: true, title: "Reel", date: date) : nil)
  }

  static func item(id: String, image: String? = "https://example.com/a.jpg") throws -> Item {
    let json = """
      {"id":"\(id)\(String(repeating: "0", count: 56))","title":"T","category":"Models","tags":["claude"],
       "image_url":\(image.map { "\"\($0)\"" } ?? "null")}
      """
    return try APIClient.decode(Item.self, from: Data(json.utf8))
  }
}

struct BriefDayTests {
  @Test func anOlderDayOpensWithItsDateAndCount() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .vi))
    guard case .day(let header) = section.pages[0] else { Issue.record("no opening page"); return }
    #expect(header.title == "Thứ Sáu, 27/11")
    #expect(header.detail == "54 tin")
    #expect(header.line == "Thứ Sáu, 27/11 · 54 tin")
    #expect(header.count == 54)
    #expect(header.shown == 3)
    #expect(section.pages.map(\.id) == ["day-2026-11-27", "story-2026-11-27-1", "story-2026-11-27-2", "story-2026-11-27-3"])
  }

  @Test func englishNamesTheDayAndCountsStories() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27", total: 1), lang: .en))
    guard case .day(let header) = section.pages[0] else { Issue.record("no opening page"); return }
    #expect(header.line == "Friday, Nov 27 · 1 story")
    #expect(BriefDayHeader.make(date: "2026-11-23", count: 12, shown: 8, lang: .en).line == "Monday, Nov 23 · 12 stories")
    #expect(BriefDayHeader.make(date: "2026-11-29", count: 12, shown: 8, lang: .vi).title == "Chủ Nhật, 29/11")
  }

  @Test func theCountIsEveryRankedStoryNotTheDigest() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27", total: 130), lang: .en))
    guard case .day(let header) = section.pages[0] else { return }
    #expect(header.count == 130, "100 listed plus the 30 the twin says are more")
  }

  @Test func aDayVideoFollowsTheOpeningPage() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-10-16", video: true), lang: .en))
    #expect(section.pages[1].id == "video-2026-10-16")
  }

  @Test func theBriefShowsAtMostEightBullets() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27", bullets: 15), lang: .en))
    #expect(section.pages.count == 9)
    #expect(section.storyIds.count == 8)
  }

  @Test func aDayWithoutADigestHasNoSection() {
    #expect(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27", bullets: 0), lang: .vi) == nil)
  }

  @Test func storiesLoadedLaterGiveTheirImageAndTopic() throws {
    let day = BriefDayFixture.day("2026-11-27")
    let plain = try #require(BriefDayBuilder.section(day, lang: .en))
    guard case .story(let before) = plain.pages[1] else { return }
    #expect(before.imageURL == nil)
    #expect(before.row.topic == "Agents", "the ranked list's category colors the gradient before the story loads")
    #expect(before.row.topicColor == Topic.color(forCategory: "Agents"))

    let loaded = try BriefDayFixture.item(id: "00000001")
    let rich = try #require(BriefDayBuilder.section(day, items: ["00000001": loaded], lang: .en))
    guard case .story(let after) = rich.pages[1] else { return }
    #expect(after.imageURL?.absoluteString == "https://example.com/a.jpg")
    #expect(after.row.topic == "claude")
    #expect(after.row.topicColor == Topic.color(forTag: "claude"))
    let none = try #require(BriefDayBuilder.section(day, items: ["00000001": loaded], lang: .en, withImages: false))
    guard case .story(let bare) = none.pages[1] else { return }
    #expect(bare.imageURL == nil)
  }
}

struct BriefDayPreviewTests {
  @Test func anOlderDayPreviewsItsFirstStoriesAndEachOneIsOfItsPages() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27", bullets: 6), lang: .en))
    guard case .day(let header) = section.pages[0] else { Issue.record("no opening page"); return }
    #expect(header.top.count == BriefDeck.topCount, "capped, though the day shows 6")
    #expect(header.top.map(\.position) == Array(1...BriefDeck.topCount))
    let ids = Set(section.pages.map(\.id))
    for story in header.top { #expect(ids.contains(story.pageId)) }
    #expect(header.top[0].pageId == "story-2026-11-27-1", "dated, so it never collides with today's")
  }
}

struct BriefFlowTests {
  func makeFlow(tail: BriefTail? = .loading) throws -> BriefFlow {
    let feed = try Fixtures.feed()
    let deck = BriefDeck.build(feed: feed, lang: .en)
    let a = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .en))
    let b = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-26"), lang: .en))
    return BriefFlow(deck: deck, past: [a, b], tail: tail)
  }

  @Test func everyPageHasItsOwnIdAcrossDays() throws {
    let ids = try makeFlow().pages.map(\.id)
    #expect(Set(ids).count == ids.count)
    #expect(ids.first == "cover")
    #expect(ids.contains("end"))
    #expect(ids.contains("day-2026-11-27") && ids.contains("story-2026-11-26-3"))
    #expect(ids.last == "tail")
  }

  @Test func theEndOfTodayComesBeforeYesterday() throws {
    let ids = try makeFlow().pages.map(\.id)
    let end = try #require(ids.firstIndex(of: "end"))
    #expect(ids[end + 1] == "day-2026-11-27")
  }

  @Test func progressIsPerDay() throws {
    let flow = try makeFlow()
    let today = try #require(flow.progress(of: "end"))
    #expect(today.position == today.total)
    let second = try #require(flow.progress(of: "story-2026-11-26-2"))
    #expect(second.position == 3 && second.total == 4)
    #expect(flow.progress(of: "tail") == nil)
  }

  @Test func eachPageKnowsItsDay() throws {
    let flow = try makeFlow()
    #expect(flow.date(of: "story-2") == "2026-11-28")
    #expect(flow.date(of: "story-2026-11-26-1") == "2026-11-26")
    #expect(flow.date(of: "tail") == "2026-11-26")
    #expect(flow.date(of: "nope") == nil)
  }

  @Test func lookupsAnswerLikeAScanOfThePages() throws {
    let flow = try makeFlow()
    #expect(flow.ids == flow.pages.map(\.id))
    for (index, page) in flow.pages.enumerated() {
      #expect(flow.index(of: page.id) == index)
      #expect(flow.page(withId: page.id) == page)
      #expect(flow.contains(page.id))
    }
    #expect(flow.page(withId: "nope") == nil && flow.index(of: "nope") == nil && !flow.contains("nope"))
  }

  @Test func storyIdsListEachStoryOnceInReadingOrder() throws {
    let feed = try Fixtures.feed()
    let deck = BriefDeck.build(feed: feed, lang: .en)
    let same = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .en))
    let flow = BriefFlow(deck: deck, past: [same, same], tail: nil)
    let scanned = flow.pages.compactMap { page -> String? in
      if case .story(let story) = page { return story.row.itemId }
      return nil
    }
    var seen = Set<String>()
    #expect(flow.storyIds == scanned.filter { seen.insert($0).inserted })
    #expect(Set(flow.storyIds).count == flow.storyIds.count)
  }

  @Test func aPageRepeatedInTwoDaysBelongsToTheFirst() throws {
    let feed = try Fixtures.feed()
    let deck = BriefDeck.build(feed: feed, lang: .en)
    let same = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .en))
    let flow = BriefFlow(deck: deck, past: [same, same], tail: nil)
    #expect(flow.date(of: "day-2026-11-27") == "2026-11-27")
    #expect(flow.progress(of: "day-2026-11-27")?.position == 1)
  }

  @Test func equalFlowsCompareEqual() throws {
    #expect(try makeFlow() == makeFlow())
    #expect(try makeFlow() != makeFlow(tail: .start))
  }

  @Test func aRepeatedIdIsDroppedSoTheScrollPositionStaysUnique() throws {
    let feed = try Fixtures.feed()
    let deck = BriefDeck.build(feed: feed, lang: .en)
    let same = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .en))
    let ids = BriefFlow(deck: deck, past: [same, same], tail: nil).pages.map(\.id)
    #expect(Set(ids).count == ids.count)
  }

  @Test func anEmptyTodayLeavesNoCoverOrEnd() throws {
    let a = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .en))
    let flow = BriefFlow(deck: BriefDeck(pages: [], date: nil, learned: []), past: [a], tail: .loading)
    let ids = flow.pages.map(\.id)
    #expect(!ids.contains("cover") && !ids.contains("end"))
  }
}
