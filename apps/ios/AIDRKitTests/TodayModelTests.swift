import AIDRKit
import Foundation
import Testing

struct TodayModelTests {

  static func item(_ id: String, title: String, titleVi: String? = nil, category: String? = nil, tags: [String] = [], summary: String? = nil, summaryVi: String? = nil) throws -> Item {
    var object: [String: Any] = ["id": id, "url": "https://www.example.com/\(id)", "title": title, "tags": tags]
    if let titleVi { object["title_vi"] = titleVi }
    if let category { object["category"] = category }
    if let summary { object["summary"] = summary }
    if let summaryVi { object["summary_vi"] = summaryVi }
    let data = try JSONSerialization.data(withJSONObject: object)
    return try APIClient.decode(Item.self, from: data)
  }

  @Test func dayHeadingReadsLikeTheWeb() throws {
    #expect(TodayFormat.dayHeading("2026-11-28", lang: .en) == "Saturday, Nov 28, 2026")
    let vi = try #require(TodayFormat.dayHeading("2026-11-28", lang: .vi))
    #expect(vi == "Thứ Bảy, 28 thg 11, 2026")
    #expect(TodayFormat.dayHeading("nope", lang: .en) == nil)
  }

  @Test func dayTitleHasNoYear() {
    #expect(TodayFormat.dayTitle("2026-12-09", lang: .en) == "Wednesday, December 9")
    #expect(TodayFormat.dayTitle("2026-12-09", lang: .vi) == "Thứ Tư, 9 tháng 12")
    #expect(TodayFormat.dayTitle("nope", lang: .en) == nil)
  }

  @Test func summaryNamesTheBriefCount() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    let updated = now.addingTimeInterval(-2 * 60)
    #expect(TodayFormat.summary(count: 65, inBrief: 14, updatedAt: updated, now: now, lang: .en) == "65 stories · 14 in the brief · updated 2m ago")
    #expect(TodayFormat.summary(count: 65, inBrief: 14, updatedAt: updated, now: now, lang: .vi) == "65 tin · 14 trong bản tin · cập nhật 2 phút trước")
    #expect(TodayFormat.summary(count: 65, inBrief: 0, updatedAt: nil, now: now, lang: .en) == "65 stories")
  }

  /// With "Only my topics" on, the header says how many of the day's stories
  /// are on the topics, beside the day's count and the brief, which is the
  /// same for everyone, so each number matches what the page lists.
  @Test func summaryNamesHowManyAreOnTheReadersTopics() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    #expect(
      TodayFormat.summary(count: 65, onTopics: 9, inBrief: 14, updatedAt: nil, now: now, lang: .en)
        == "65 stories · 9 on your topics · 14 in the brief")
    #expect(
      TodayFormat.summary(count: 65, onTopics: 0, inBrief: 14, updatedAt: nil, now: now, lang: .vi)
        == "65 tin · 0 về chủ đề của bạn · 14 trong bản tin")
  }

  @Test func agoPortsTheWebsTimeAgo() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    func ago(_ seconds: Double, _ lang: Lang, short: Bool = false) -> String {
      TodayFormat.ago(now.addingTimeInterval(-seconds), now: now, lang: lang, short: short)
    }
    #expect(ago(5, .en) == "1m ago")
    #expect(ago(9 * 60, .vi) == "9 phút trước")
    #expect(ago(9 * 3600, .en) == "9h ago")
    #expect(ago(9 * 3600, .vi, short: true) == "9 giờ")
    #expect(ago(9 * 3600, .en, short: true) == "9h")
    #expect(ago(3 * 86400, .vi) == "3 ngày trước")
    #expect(ago(-60, .en) == "1m ago")
  }

  @Test func summaryLine() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    let updated = now.addingTimeInterval(-9 * 60)
    #expect(TodayFormat.summary(count: 30, updatedAt: updated, now: now, lang: .vi) == "30 tin · cập nhật 9 phút trước")
    #expect(TodayFormat.summary(count: 30, updatedAt: updated, now: now, lang: .en) == "30 stories · updated 9m ago")
    #expect(TodayFormat.summary(count: 30, updatedAt: nil, now: now, lang: .en) == "30 stories")
  }

  /// Offline, the note above the header names the save time, so the header
  /// does not repeat a second, older-looking "updated" time under it.
  @Test func offlineHeaderShowsOnlyTheCount() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    let updated = now.addingTimeInterval(-9 * 60)
    #expect(TodayFormat.summary(count: 30, updatedAt: updated, offline: true, now: now, lang: .en) == "30 stories")
    #expect(TodayFormat.summary(count: 30, updatedAt: updated, offline: true, now: now, lang: .vi) == "30 tin")
  }

  /// Categories read in the reader's language on a row; English keeps the feed's name.
  @Test func rowMetaNamesTheCategoryInTheReadersLanguage() throws {
    let story = try Self.item("a1", title: "T", category: "Regulation")
    let now = Date()
    #expect(TodayFormat.rowMeta(story, now: now, lang: .vi) == "Chính sách · example.com")
    #expect(TodayFormat.rowMeta(story, now: now, lang: .en) == "Regulation · example.com")
    let other = try Self.item("a2", title: "T", category: "Robotics")
    #expect(TodayFormat.rowMeta(other, now: now, lang: .vi) == "Robotics · example.com")
    // An unknown publisher keeps its bare host as the name and gets a letter tile.
    let parts = TodayFormat.rowMetaParts(story, now: now, lang: .en)
    #expect(parts.topic == "Regulation")
    #expect(parts.source?.name == "example.com")
    #expect(parts.source?.asset == nil)
  }

  @Test func hostDropsWww() {
    #expect(TodayFormat.host("https://www.marktechpost.com/2026/11/28/x/") == "marktechpost.com")
    #expect(TodayFormat.host("https://the-decoder.com/a") == "the-decoder.com")
    #expect(TodayFormat.host("") == nil)
  }

  @Test func aStoryWithoutATitleInTheReadersLanguageIsLeftOut() throws {
    let items = [
      try Self.item("a", title: "English only"),
      try Self.item("b", title: "Both", titleVi: "Cả hai"),
    ]
    #expect(TodayStories.visible(items, lang: .en).map(\.id) == ["a", "b"])
    let vi = TodayStories.visible(items, lang: .vi)
    #expect(vi.map(\.id) == ["b"])
    #expect(vi.first?.title == "Cả hai")
  }

  @Test func interestChipsCountTodaysStoriesAndFilterTheList() throws {
    let feed = try Fixtures.feed()
    for lang in [Lang.en, .vi] {
      let today = TodayStories.today(feed, lang: lang)
      #expect(today.date == "2026-11-28")
      let counts = TodayStories.interestCounts(today.stories)
      #expect(Set(counts.keys) == Set(ReaderInterest.allCases), "every topic has a chip, also one with no story today")
      let busy = counts.filter { $0.value > 0 }.map(\.key).sorted { $0.rawValue < $1.rawValue }
      #expect(busy.count >= 2)
      for interest in busy {
        #expect(TodayStories.filter(today.stories, interests: [interest]).count == counts[interest])
      }
      // Two topics list the stories of either, each once, in rank order.
      let pair = Set(busy.prefix(2))
      let both = TodayStories.filter(today.stories, interests: pair)
      #expect(both.map(\.id) == today.stories.filter { Personalize.matches($0.item, pair) }.map(\.id))
      #expect(both.count >= (busy.prefix(2).compactMap { counts[$0] }.max() ?? 0))
      #expect(TodayStories.filter(today.stories).count == today.stories.count, "no topic is every story")
    }
  }

  @Test func digestShowMoreStepsEightTwelveSixteen() throws {
    #expect(TodayDigest.steps == [8, 12, 16])
    #expect(TodayDigest.next(after: 8) == 12)
    #expect(TodayDigest.next(after: 12) == 16)
    #expect(TodayDigest.next(after: 16) == 16)
    let feed = try Fixtures.feed()
    #expect(TodayDigest.rows(feed, lang: .en).count == 16)
  }

  @Test func aStoryShowsOnceInTheDigest() throws {
    let feed = try Fixtures.feed()
    let rows = TodayDigest.rows(feed, lang: .en)
    let first = try #require(rows.first { $0.itemId != nil })
    var uncited = first
    uncited.itemId = nil
    let crowded = rows + [first, uncited, uncited]
    let unique = TodayDigest.unique(crowded)
    let ids = unique.compactMap(\.itemId)
    #expect(Set(ids).count == ids.count, "no story twice")
    #expect(unique.filter { $0.itemId == nil }.count >= 2, "bullets that cite nothing stay")
    #expect(unique.first?.rank == rows.first?.rank, "the first row keeps its place")
  }

  /// A tag narrows the brief and each row keeps its rank. The reader's topics
  /// have no say here: the brief is the same for everyone (#1325).
  @Test func digestTagFilterKeepsEachRowsOwnRank() throws {
    let feed = try Fixtures.feed()
    let items = feed.itemsById
    let all = TodayDigest.rows(feed, lang: .en)
    var found: String?
    for row in all where found == nil {
      found = row.itemId.flatMap { items[$0] }?.tags.first
    }
    let tag = try #require(found)
    let rows = TodayDigest.rows(feed, lang: .en, tag: tag)
    #expect(!rows.isEmpty)
    #expect(rows.count <= all.count)
    for row in rows {
      let item = try #require(row.itemId.flatMap { items[$0] })
      #expect(TodayStories.hasTag(item, tag))
      #expect(all.first { $0.rank == row.rank }?.text == row.text)
    }
  }

  @Test func summaryAndSecondTitleComeFromTheirOwnColumns() throws {
    let item = try Self.item("a", title: "Hello", titleVi: "Xin chào", summary: "English summary", summaryVi: "Tóm tắt")
    let vi = try #require(TodayStories.visible([item], lang: .vi, bilingual: true).first)
    #expect(vi.summary == "Tóm tắt")
    #expect(vi.secondTitle == "Hello")
    let en = try #require(TodayStories.visible([item], lang: .en).first)
    #expect(en.summary == "English summary")
    #expect(en.secondTitle == nil)
    let same = try Self.item("b", title: "Same", titleVi: "Same")
    #expect(TodayStories.visible([same], lang: .vi, bilingual: true).first?.secondTitle == nil)
  }

  @Test func tagFilterMatchesTagsAndTitlesAndCombinesWithTopics() throws {
    let a = try Self.item("a", title: "Nvidia earnings", category: "Chips", tags: ["nvidia"])
    let b = try Self.item("b", title: "Nvidia sues", titleVi: "Nvidia kiện", category: "Legal")
    let c = try Self.item("c", title: "Other", category: "Chips", tags: ["amd"])
    let stories = TodayStories.visible([a, b, c], lang: .en)
    #expect(TodayStories.filter(stories, tag: "NVIDIA").map(\.id) == ["a", "b"])
    #expect(TodayStories.filter(stories, interests: [.chips], tag: "nvidia").map(\.id) == ["a"])
    #expect(TodayStories.filter(stories, interests: [.chips]).map(\.id) == ["a", "c"])
    #expect(TodayStories.filter(stories, interests: [.chips, .policy]).map(\.id) == ["a", "b", "c"], "either topic")
    let json = #"[{"tag":"nvidia","count":40},{"tag":"Nvidia","count":3},{"tag":"zzz","count":9}]"#
    let trending = try APIClient.decode([TrendingTag].self, from: Data(json.utf8))
    #expect(TodayStories.tagChips(trending, stories: stories) == [TodayChip(name: "nvidia", count: 2)])
  }

  /// Owner's TestFlight note, build 473: the sheet offered "16" over a 14-story
  /// brief, a topic with 0 stories, and a dozen tags that each kept one story.
  @Test func theDisplaySheetOffersOnlyChoicesThatChangeThePage() throws {
    #expect(BriefLength.choices(rows: 14).map(\.count) == [8, 12, 16])
    #expect(BriefLength.choices(rows: 14).map(\.rows) == [8, 12, 14], "the last choice is the whole brief, not a 16 it cannot fill")
    #expect(BriefLength.choices(rows: 14).map(\.isAll) == [false, false, true])
    #expect(BriefLength.choices(rows: 16).map(\.rows) == [8, 12, 16])
    #expect(BriefLength.choices(rows: 10).map(\.rows) == [8, 10], "12 would show the same 10 rows as all")
    #expect(BriefLength.choices(rows: 8).isEmpty, "every count shows the same 8 rows: nothing to choose")
    #expect(BriefLength.choices(rows: 0).isEmpty)
    let ten = BriefLength.choices(rows: 10)
    #expect(BriefLength.chosen(8, in: ten)?.rows == 8)
    #expect(BriefLength.chosen(12, in: ten)?.isAll == true, "a saved 12 over a 10-row brief is the whole brief")
    #expect(BriefLength.chosen(16, in: BriefLength.choices(rows: 14))?.rows == 14)
    #expect(BriefLength.chosen(12, in: BriefLength.choices(rows: 14))?.rows == 12)

    let a = try Self.item("a", title: "Nvidia earnings", category: "Chips", tags: ["nvidia"])
    let b = try Self.item("b", title: "Nvidia ships", category: "Chips", tags: ["nvidia"])
    let c = try Self.item("c", title: "Other", category: "Research", tags: ["amd"])
    let stories = TodayStories.visible([a, b, c], lang: .en)
    let counts = TodayStories.interestCounts(stories)
    #expect(TodayStories.offeredInterests(counts, followed: []) == [.papers, .chips], "no topic with 0 stories today")
    #expect(
      TodayStories.offeredInterests(counts, followed: [.products]) == [.papers, .products, .chips],
      "a followed topic stays, so the reader can unfollow it")

    let json = #"[{"tag":"amd","count":40},{"tag":"nvidia","count":9},{"tag":"zzz","count":9}]"#
    let trending = try APIClient.decode([TrendingTag].self, from: Data(json.utf8))
    #expect(
      TodayStories.tagChips(trending, stories: stories, limit: 6, atLeast: 2) == [TodayChip(name: "nvidia", count: 2)],
      "a tag that keeps one story is not a filter")
  }

  @Test func neighborsStepAlongTheOpenList() {
    let ids = ["a", "b", "c"]
    #expect(StoryNeighbors.adjacent("b", in: ids, step: 1) == "c")
    #expect(StoryNeighbors.adjacent("b", in: ids, step: -1) == "a")
    #expect(StoryNeighbors.adjacent("a", in: ids, step: -1) == nil)
    #expect(StoryNeighbors.adjacent("c", in: ids, step: 1) == nil)
    #expect(StoryNeighbors.adjacent("missing", in: ids, step: 1) == nil)
  }
}
