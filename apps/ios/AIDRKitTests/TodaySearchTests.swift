import AIDRKit
import Foundation
import Testing

struct TodaySearchTests {
  static let now = Date(timeIntervalSince1970: 1_800_000_000)

  /// `age` in days before `now`.
  static func item(
    _ id: String, title: String, titleVi: String? = nil, category: String? = nil, tags: [String] = [],
    summary: String? = nil, summaryVi: String? = nil, age: Double? = nil
  ) throws -> Item {
    var object: [String: Any] = ["id": id, "url": "https://www.example.com/\(id)", "title": title, "tags": tags]
    if let titleVi { object["title_vi"] = titleVi }
    if let category { object["category"] = category }
    if let summary { object["summary"] = summary }
    if let summaryVi { object["summary_vi"] = summaryVi }
    if let age { object["published_at"] = Int(now.timeIntervalSince1970 - age * 86400) }
    return try APIClient.decode(Item.self, from: JSONSerialization.data(withJSONObject: object))
  }

  static let items: [Item] = {
    [
      try! item("1", title: "Nvidia unveils a new chip", titleVi: "Nvidia ra mắt chip mới", category: "Chips", tags: ["nvidia"], summary: "Faster inference.", summaryVi: "Suy luận nhanh hơn."),
      try! item("2", title: "OpenAI ships a model", titleVi: "OpenAI phát hành mô hình", category: "Models", tags: ["openai"], summary: "Nvidia hardware runs it."),
      try! item("3", title: "Người dùng Việt đông hơn", titleVi: "Người dùng Việt đông hơn", category: "Industry"),
      try! item("1", title: "Duplicate id", category: "Chips"),
    ]
  }()

  // MARK: Query parsing

  @Test func aHashtagIsATagTermAndAWordIsNot() {
    let query = SearchQuery("  #Anthropic claude, ")
    #expect(query.terms == [.init(text: "anthropic", isTag: true), .init(text: "claude", isTag: false)])
  }

  @Test func queriesFoldCaseAccentsAndTagPunctuation() {
    #expect(SearchQuery("ĐÔNG").terms.map(\.text) == ["dong"])
    #expect(SearchQuery("#open-source").terms == [.init(text: "opensource", isTag: true)])
    #expect(SearchQuery("(openai),").terms.map(\.text) == ["openai"])
    #expect(SearchQuery("# ... ").isEmpty)
  }

  // MARK: Matching

  @Test func titleHitsOutrankSummaryHitsAndTiesKeepFeedOrder() {
    let index = SearchIndex(items: Self.items)
    #expect(index.count == 3)
    #expect(index.search("nvidia", lang: .en, now: Self.now).map(\.id) == ["1", "2"])
    #expect(index.search("ai", lang: .en, now: Self.now).map(\.id).first == "2")
  }

  @Test func caseAndAccentsDoNotMatter() {
    let index = SearchIndex(items: Self.items)
    #expect(index.search("NGUOI DUNG", lang: .vi, now: Self.now).map(\.id) == ["3"])
    #expect(index.search("dong", lang: .vi, now: Self.now).map(\.id) == ["3"])
    #expect(index.search("việt", lang: .vi, now: Self.now).map(\.id) == ["3"])
  }

  @Test func everyWordMustMatchAndTagsAndCategoriesCount() {
    let index = SearchIndex(items: Self.items)
    #expect(index.search("nvidia chip", lang: .en, now: Self.now).map(\.id) == ["1"])
    #expect(index.search("nvidia banana", lang: .en, now: Self.now).isEmpty)
    #expect(index.search("models", lang: .en, now: Self.now).map(\.id) == ["2"])
    #expect(index.search("   ", lang: .en, now: Self.now).isEmpty)
  }

  @Test func eachLanguageSearchesOnlyItsOwnColumns() {
    let index = SearchIndex(items: Self.items)
    #expect(index.search("suy luan", lang: .vi, now: Self.now).map(\.id) == ["1"])
    #expect(index.search("suy luan", lang: .en, now: Self.now).isEmpty)
    #expect(index.search("inference", lang: .en, now: Self.now).map(\.id) == ["1"])
    #expect(index.search("inference", lang: .vi, now: Self.now).isEmpty)
    // Story 2 has no Vietnamese summary: its English one never answers a Vietnamese search.
    #expect(index.search("hardware", lang: .vi, now: Self.now).isEmpty)
  }

  @Test func aStoryWithoutATitleInTheLanguageIsNeverAHit() throws {
    let index = SearchIndex(items: [try Self.item("9", title: "Only English anthropic", tags: ["anthropic"])])
    #expect(index.search("anthropic", lang: .en, now: Self.now).count == 1)
    #expect(index.search("#anthropic", lang: .vi, now: Self.now).isEmpty)
  }

  @Test func aHashtagAndAWordFindTheSameStoryAndTheTagWinsOverATitleMention() throws {
    let index = SearchIndex(items: [
      try Self.item("a", title: "Anthropic mentioned in passing", tags: ["claude"]),
      try Self.item("b", title: "A new model ships", tags: ["Anthropic"]),
    ])
    #expect(Set(index.search("Anthropic", lang: .en, now: Self.now).map(\.id)) == ["a", "b"])
    #expect(index.search("#ANTHROPIC", lang: .en, now: Self.now).map(\.id) == ["b", "a"])
    #expect(index.search("#anthropic", lang: .en, now: Self.now).map(\.id) == ["b", "a"])
  }

  @Test func aTagMatchesWithOrWithoutItsPunctuation() throws {
    let index = SearchIndex(items: [try Self.item("a", title: "A release", tags: ["open-source"])])
    #expect(index.search("#opensource", lang: .en, now: Self.now).count == 1)
    #expect(index.search("#open-source", lang: .en, now: Self.now).count == 1)
  }

  /// A trending chip is picked from either headline, so its tap must find the
  /// story even when the reader's headline words the name differently.
  @Test func aTrendingPhraseFindsTheStoriesThatPutItOnScreen() throws {
    let index = SearchIndex(items: [
      try Self.item("a", title: "AI Attacks Force 7 Portals Offline", titleVi: "Tấn công AI làm sập 7 cổng"),
      try Self.item("b", title: "A chat app", titleVi: "Một ứng dụng", tags: ["ChatGPT Violence Tools"]),
    ])
    #expect(index.search("#AI Attacks Force 7", lang: .vi, now: Self.now).map(\.id) == ["a"])
    #expect(index.search("#ChatGPT Violence Tools", lang: .vi, now: Self.now).map(\.id) == ["b"])
    // Without the "#" it is a Vietnamese word search, which has no such words.
    #expect(index.search("attacks force", lang: .vi, now: Self.now).isEmpty)
  }

  @Test func similarStoriesShareSomeWordsOrTwoTagsAndNeverRepeatAHit() throws {
    let index = SearchIndex(items: [
      try Self.item("hit", title: "Claude gets a violence filter", tags: ["anthropic", "safety"]),
      try Self.item("tags", title: "A new policy", tags: ["anthropic", "safety"]),
      try Self.item("word", title: "Report on violence online"),
      try Self.item("two", title: "A violence filter for chat"),
      try Self.item("one-tag", title: "Funding news", tags: ["anthropic"]),
      try Self.item("none", title: "Chip prices"),
    ])
    let hits = index.search("claude violence filter", lang: .en, now: Self.now)
    #expect(hits.map(\.id) == ["hit"])
    let similar = index.similar("claude violence filter", lang: .en, to: hits, now: Self.now)
    #expect(similar.map(\.id) == ["two", "word", "tags"])
    #expect(index.similar("claude violence filter", lang: .vi, to: [], now: Self.now).isEmpty)
  }

  /// Tester feedback: "Not found when search. Relax to show more related."
  /// With no exact hit, a word may match the other language's columns, and
  /// the result is still a story the reader can read in their own language.
  @Test func withNoHitAWordInTheOtherLanguageStillFindsARelatedStory() {
    let index = SearchIndex(items: Self.items)
    #expect(index.search("inference", lang: .vi, now: Self.now).isEmpty)
    #expect(index.similar("inference", lang: .vi, to: [], now: Self.now).map(\.id) == ["1"])
    // Story 2 has a Vietnamese headline, so its English summary can lead a Vietnamese reader to it.
    #expect(index.similar("hardware", lang: .vi, to: [], now: Self.now).map(\.id) == ["2"])
    // With exact hits the related list stays in the reader's language.
    let hits = index.search("nvidia", lang: .vi, now: Self.now)
    #expect(!index.similar("nvidia inference", lang: .vi, to: hits, now: Self.now).contains { $0.id == "2" })
  }

  @Test func withNoHitAStoryWithoutATitleInTheLanguageIsStillNeverOffered() throws {
    let index = SearchIndex(items: [try Self.item("9", title: "Only English anthropic", tags: ["anthropic"])])
    #expect(index.similar("anthropic banana", lang: .vi, to: [], now: Self.now).isEmpty)
    #expect(index.similar("anthropic banana", lang: .en, to: [], now: Self.now).map(\.id) == ["9"])
  }

  /// A word in a third of the stories says little beside a rarer one, but
  /// when it is all that matched, it still beats an empty page.
  @Test func withNoHitACommonWordCountsWhenNothingRarerMatched() throws {
    let launches = try (0..<11).map { try Self.item("c\($0)", title: "Launch news \($0)") }
    let others = try (0..<20).map { try Self.item("o\($0)", title: "Other story \($0)") }
    let index = SearchIndex(items: launches + others)
    let loose = index.similar("launch banana", lang: .en, to: [], now: Self.now)
    #expect(loose.count == 10)
    #expect(loose.allSatisfy { $0.id.hasPrefix("c") })
    // Beside an exact hit the common word still counts for nothing.
    #expect(index.similar("launch banana", lang: .en, to: [launches[0]], now: Self.now).isEmpty)
  }

  @Test func withNoHitTheClosestStoriesLendTheirTags() throws {
    let index = SearchIndex(items: [
      try Self.item("word", title: "A violence filter", tags: ["safety", "policy"]),
      try Self.item("tags", title: "Something else", tags: ["safety", "policy"]),
      try Self.item("none", title: "Chip prices", tags: ["chips"]),
    ])
    #expect(index.similar("violence banana", lang: .en, to: [], now: Self.now).map(\.id) == ["word", "tags"])
  }

  @Test func theStartOfAWordAndSmallTyposMatch() throws {
    let index = SearchIndex(items: [try Self.item("a", title: "Anthropic launches Claude", tags: ["anthropic"])])
    #expect(index.search("anthro", lang: .en, now: Self.now).count == 1)
    #expect(index.search("anthropik", lang: .en, now: Self.now).count == 1)
    #expect(index.search("antropic", lang: .en, now: Self.now).count == 1)
    // Short words are exact: one wrong letter in "ai" is another word.
    #expect(index.search("xl", lang: .en, now: Self.now).isEmpty)
    #expect(index.search("anthropocene", lang: .en, now: Self.now).isEmpty)
  }

  @Test func theSourceIsSearchable() throws {
    let index = SearchIndex(items: [try Self.item("a", title: "A release")])
    #expect(index.search("example", lang: .en, now: Self.now).count == 1)
  }

  @Test func newerStoriesWinAmongEqualMatchesButNotOverABetterField() throws {
    let index = SearchIndex(items: [
      try Self.item("old", title: "Claude update", age: 30),
      try Self.item("new", title: "Claude update", age: 1),
      try Self.item("tagonly", title: "Something else", tags: ["claude"], age: 0),
    ])
    #expect(index.search("claude", lang: .en, now: Self.now).map(\.id) == ["new", "old", "tagonly"])
  }

  @Test func coversEveryLoadedDay() throws {
    let feed = try Fixtures.feed()
    let index = SearchIndex(feed: feed)
    #expect(index.count == Set(feed.days.flatMap(\.items).map(\.id)).count)
    let older = try #require(feed.days.last?.items.first)
    #expect(index.search(older.title, lang: .en).map(\.id).contains(older.id))
  }

  // MARK: Suggestions

  @Test func suggestionsCompleteTheWordBeingTypedMostUsedFirst() throws {
    let index = SearchIndex(items: [
      try Self.item("a", title: "One", category: "Models", tags: ["anthropic", "claude"]),
      try Self.item("b", title: "Two", tags: ["anthropic"]),
      try Self.item("c", title: "Three", tags: ["antitrust"]),
    ])
    let out = index.suggestions(for: "ant", lang: .en)
    #expect(out.map(\.label) == ["#anthropic", "#antitrust"])
    #expect(out.map(\.count) == [2, 1])
    #expect(out.first?.completion == "#anthropic")
    #expect(index.suggestions(for: "claude ant", lang: .en).first?.completion == "claude #anthropic")
    #expect(index.suggestions(for: "mod", lang: .en).map(\.kind) == [.topic])
    #expect(index.suggestions(for: "#anthropic", lang: .en).isEmpty)
    #expect(index.suggestions(for: "a", lang: .en).isEmpty)
    #expect(index.suggestions(for: "ant ", lang: .en).isEmpty)
  }
}
