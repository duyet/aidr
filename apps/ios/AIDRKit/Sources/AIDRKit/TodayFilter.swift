import Foundation

public struct TodayFilter: Sendable {
  public static let tagLimit = 6
  public static let tagFloor = 2

  public let date: String?
  public let day: [TodayStory]
  public let stories: [TodayStory]
  public let counts: [ReaderInterest: Int]
  public let tags: [TodayChip]
  public let interests: Set<ReaderInterest>
  public let only: Set<ReaderInterest>
  public let tag: String?
  public let ranked: [TodayStory]
  /// Every story in the filtered list, older days included.
  public let onTopics: Int?
  /// Only the stories `stories` counts, so the header compares like with like.
  public let onTopicsToday: Int?

  public var isFiltered: Bool { !only.isEmpty || tag != nil }

  public var noTopicMatch: Bool { onTopics == 0 && !stories.isEmpty }

  public init(
    feed: Feed, lang: Lang, bilingual: Bool, interests: Set<ReaderInterest>, only: Set<ReaderInterest>,
    tag requested: String?, hidden: Set<String>, extra: [Item] = [],
    length: ReaderSummaryLength = .short
  ) {
    let today = TodayStories.today(feed, lang: lang, bilingual: bilingual, length: length)
    let scope = TodayStories.scope(feed, lang: lang, bilingual: bilingual, length: length).filter { !hidden.contains($0.id) }
    var seen = Set(scope.map(\.id))
    let older = TodayStories.visible(extra, lang: lang, bilingual: bilingual, length: length).filter {
      seen.insert($0.id).inserted && !hidden.contains($0.id)
    }
    let tags = TodayStories.tagChips(feed.trending, stories: scope, limit: Self.tagLimit, atLeast: Self.tagFloor)
    let tag = tags.contains { $0.name == requested } ? requested : nil
    let merged = tag != nil || !only.isEmpty ? scope + older : scope
    date = today.date
    day = today.stories
    stories = scope
    counts = TodayStories.interestCounts(merged)
    self.tags = tags
    self.interests = interests
    self.only = only
    self.tag = tag
    ranked = TodayStories.filter(merged, interests: only, tag: tag)
    onTopics = only.isEmpty ? nil : TodayStories.filter(merged, interests: only).count
    onTopicsToday = only.isEmpty ? nil : TodayStories.filter(scope, interests: only).count
  }
}
