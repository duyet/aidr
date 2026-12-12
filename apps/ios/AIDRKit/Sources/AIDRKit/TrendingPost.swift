import Foundation

public struct TrendingPost: Decodable, Sendable, Equatable {
  public var id: String
  public var lang: Lang
  public var postedAt: Int64

  public init(id: String, lang: Lang, postedAt: Int64) {
    self.id = id
    self.lang = lang
    self.postedAt = postedAt
  }
}

public enum TrendingNow {
  public static let limit = 5

  public static func posts(_ feed: Feed, lang: Lang) -> [TrendingPost] {
    var seen = Set<String>()
    return feed.trendingPosts
      .filter { $0.lang == lang }
      .sorted { $0.postedAt > $1.postedAt }
      .filter { seen.insert($0.id).inserted }
  }

  public static func ids(_ feed: Feed, lang: Lang) -> Set<String> {
    Set(posts(feed, lang: lang).map(\.id))
  }

  public static let todayWindow: TimeInterval = 24 * 60 * 60

  public static func stories(
    _ feed: Feed, lang: Lang, bilingual: Bool = false, limit: Int = TrendingNow.limit, since: Date? = nil
  ) -> [TodayStory] {
    let items = feed.itemsById
    let cutoff = since.map { Int64($0.timeIntervalSince1970) } ?? .min
    let picked = posts(feed, lang: lang).filter { $0.postedAt >= cutoff }.compactMap { items[$0.id] }
    return Array(TodayStories.visible(picked, lang: lang, bilingual: bilingual).prefix(limit))
  }
}
