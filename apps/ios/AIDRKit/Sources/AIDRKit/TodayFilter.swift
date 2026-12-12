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
  public let onTopics: Int?

  public var isFiltered: Bool { !only.isEmpty || tag != nil }

  public var noTopicMatch: Bool { onTopics == 0 && !stories.isEmpty }

  public init(
    feed: Feed, lang: Lang, bilingual: Bool, interests: Set<ReaderInterest>, only: Set<ReaderInterest>,
    tag requested: String?, hidden: Set<String>
  ) {
    let today = TodayStories.today(feed, lang: lang, bilingual: bilingual)
    let scope = TodayStories.scope(feed, lang: lang, bilingual: bilingual).filter { !hidden.contains($0.id) }
    let tags = TodayStories.tagChips(feed.trending, stories: scope, limit: Self.tagLimit, atLeast: Self.tagFloor)
    let tag = tags.contains { $0.name == requested } ? requested : nil
    date = today.date
    day = today.stories
    stories = scope
    counts = TodayStories.interestCounts(scope)
    self.tags = tags
    self.interests = interests
    self.only = only
    self.tag = tag
    ranked = TodayStories.filter(scope, interests: only, tag: tag)
    onTopics = only.isEmpty ? nil : TodayStories.filter(scope, interests: only).count
  }
}
