import Foundation

/// One `trending_posts` entry of /api/feed: a story a Telegram channel posted
/// as trending. An entry with an unknown language or no time is dropped.
public struct TrendingPost: Decodable, Sendable, Equatable {
  /// The full item id, as `Item.id`.
  public var id: String
  public var lang: Lang
  /// Seconds since the epoch.
  public var postedAt: Int64

  public init(id: String, lang: Lang, postedAt: Int64) {
    self.id = id
    self.lang = lang
    self.postedAt = postedAt
  }
}

/// What Today marks as trending: the posts in the reader's language only.
/// VI and EN channels pick their own stories, so one never stands in for the other.
public enum TrendingNow {
  /// Stories the "Trending now" strip shows at most.
  public static let limit = 5

  /// The posts in `lang`, newest first, one per story.
  public static func posts(_ feed: Feed, lang: Lang) -> [TrendingPost] {
    var seen = Set<String>()
    return feed.trendingPosts
      .filter { $0.lang == lang }
      .sorted { $0.postedAt > $1.postedAt }
      .filter { seen.insert($0.id).inserted }
  }

  /// Ids for the row badge.
  public static func ids(_ feed: Feed, lang: Lang) -> Set<String> {
    Set(posts(feed, lang: lang).map(\.id))
  }

  /// How far back Search's "today" reaches. The feed sends 48 hours of posts.
  public static let todayWindow: TimeInterval = 24 * 60 * 60

  /// The strip: newest post first, only stories the feed holds with a title in `lang`.
  /// `since` drops the posts sent before it.
  public static func stories(
    _ feed: Feed, lang: Lang, bilingual: Bool = false, limit: Int = TrendingNow.limit, since: Date? = nil
  ) -> [TodayStory] {
    let items = feed.itemsById
    let cutoff = since.map { Int64($0.timeIntervalSince1970) } ?? .min
    let picked = posts(feed, lang: lang).filter { $0.postedAt >= cutoff }.compactMap { items[$0.id] }
    return Array(TodayStories.visible(picked, lang: lang, bilingual: bilingual).prefix(limit))
  }
}
