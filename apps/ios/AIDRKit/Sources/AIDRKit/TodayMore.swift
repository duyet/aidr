import Foundation

public struct TodayEarlierDay: Identifiable, Equatable, Sendable {
  public let date: String
  public let stories: [TodayStory]

  public var id: String { date }
}

public enum TodayMore {
  public static func rest(_ stories: [TodayStory], excluding shown: Set<String>) -> [TodayStory] {
    stories.filter { !shown.contains($0.id) }
  }

  public static func earlier(
    _ days: [Day], excluding shown: Set<String>, lang: Lang, bilingual: Bool = false,
    interests: Set<ReaderInterest> = [], tag: String? = nil
  ) -> [TodayEarlierDay] {
    var seen = shown
    return days.map { day in
      let visible = TodayStories.visible(day.items, lang: lang, bilingual: bilingual)
      let stories = TodayStories.filter(visible, interests: interests, tag: tag).filter { seen.insert($0.id).inserted }
      return TodayEarlierDay(date: day.date, stories: stories)
    }
  }

  public static func wholeDay(in feed: Feed, before date: String) -> Day? {
    feed.days.dropFirst().dropLast().first { $0.date < date }
  }
}

extension APIClient {
  static let earlierDaySteps = 7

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
