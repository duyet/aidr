import Foundation

/// An earlier day under the brief: its date and the stories to show for it.
public struct TodayEarlierDay: Identifiable, Equatable, Sendable {
  public let date: String
  /// Empty when no story of the day passes the topic filter.
  public let stories: [TodayStory]

  public var id: String { date }
}

/// What Today lists under the brief: every other story of the day, then the
/// earlier days the reader asks for. A story shows once on the page.
public enum TodayMore {
  /// `stories`, kept in rank order, without the ones the brief shows.
  public static func rest(_ stories: [TodayStory], excluding shown: Set<String>) -> [TodayStory] {
    stories.filter { !shown.contains($0.id) }
  }

  /// `days` as they read under the brief: titles in `lang`, in the chosen
  /// topic and tag, without a story already on the page. With `only`, just the
  /// stories about those interests.
  public static func earlier(
    _ days: [Day], excluding shown: Set<String>, lang: Lang, bilingual: Bool = false, category: String? = nil,
    tag: String? = nil, only: Set<ReaderInterest> = []
  ) -> [TodayEarlierDay] {
    var seen = shown
    return days.map { day in
      let visible = TodayStories.visible(day.items, lang: lang, bilingual: bilingual)
      let mine = Personalize.only(TodayStories.filter(visible, category: category, tag: tag), interests: only)
      let stories = mine.filter { seen.insert($0.id).inserted }
      return TodayEarlierDay(date: day.date, stories: stories)
    }
  }

  /// The newest day before `date` that the feed holds in full. Its first day is
  /// today, and its window starts partway through the oldest, so neither counts.
  public static func wholeDay(in feed: Feed, before date: String) -> Day? {
    feed.days.dropFirst().dropLast().first { $0.date < date }
  }
}

extension APIClient {
  /// How many days with no story `earlierDay` steps over before it stops.
  static let earlierDaySteps = 7

  /// The whole of the newest day before `date` that has stories, as the web's
  /// feed pages back (`days=1&before=`). Nil when there is none.
  public func earlierDay(before date: String) async throws -> Day? {
    var cursor = date
    for _ in 0..<Self.earlierDaySteps {
      guard let previous = ArchiveCalendar.addDays(cursor, -1), previous >= ArchiveCalendar.firstDate else { return nil }
      let body = try await get(
        "api/feed",
        query: [URLQueryItem(name: "days", value: "1"), URLQueryItem(name: "before", value: cursor), Self.neutralLang])
      let page = try Self.decode(Feed.self, from: body)
      if let day = page.days.first(where: { $0.date == previous && !$0.items.isEmpty }) { return day }
      guard page.hasMore == true else { return nil }
      cursor = previous
    }
    return nil
  }
}
