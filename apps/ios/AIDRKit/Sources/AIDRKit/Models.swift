import Foundation

/// Reader language. VI and EN never fall back to each other.
public enum Lang: String, Codable, Sendable {
  case en, vi

  /// VI when the first preferred system language is Vietnamese, else EN.
  public static func preferred(_ languages: [String] = Locale.preferredLanguages) -> Lang {
    languages.first?.lowercased().hasPrefix("vi") == true ? .vi : .en
  }
}

/// GET /api/feed?days=N
public struct Feed: Decodable, Sendable, Equatable {
  public var tldr: Tldr?
  public private(set) var days: [Day]
  public var categories: [CategoryCount]
  public var trending: [TrendingTag]
  /// Stories the Telegram channels posted as trending in the last 48 hours, per language.
  /// Empty when the server sends none.
  public var trendingPosts: [TrendingPost]
  public var learnedKeywords: [String]
  public var totalStories: Int?
  /// Milliseconds since the epoch.
  public var updatedAt: Int64?
  /// Whether the server holds stories older than this window. Nil when it does not say.
  public var hasMore: Bool?
  /// Every item in the feed by id, built once when the feed is decoded.
  public let itemsById: [String: Item]

  enum CodingKeys: String, CodingKey {
    case tldr, days, categories, trending, trendingPosts, learnedKeywords, totalStories, updatedAt, hasMore
  }

  public static func == (lhs: Feed, rhs: Feed) -> Bool {
    lhs.tldr == rhs.tldr && lhs.days == rhs.days && lhs.categories == rhs.categories
      && lhs.trending == rhs.trending && lhs.trendingPosts == rhs.trendingPosts
      && lhs.learnedKeywords == rhs.learnedKeywords && lhs.totalStories == rhs.totalStories
      && lhs.updatedAt == rhs.updatedAt && lhs.hasMore == rhs.hasMore
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    tldr = try c.decodeIfPresent(Tldr.self, forKey: .tldr)
    days = try c.decodeLossy(Day.self, forKey: .days)
    categories = try c.decodeLossy(CategoryCount.self, forKey: .categories)
    trending = try c.decodeLossy(TrendingTag.self, forKey: .trending)
    trendingPosts = try c.decodeLossy(TrendingPost.self, forKey: .trendingPosts)
    learnedKeywords = try c.decodeLossy(String.self, forKey: .learnedKeywords)
    totalStories = try c.decodeIfPresent(Int.self, forKey: .totalStories)
    updatedAt = try c.decodeIfPresent(Int64.self, forKey: .updatedAt)
    hasMore = try c.decodeIfPresent(Bool.self, forKey: .hasMore)
    var byId: [String: Item] = [:]
    for day in days { for item in day.items where byId[item.id] == nil { byId[item.id] = item } }
    itemsById = byId
  }

  public var updatedDate: Date? {
    updatedAt.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) }
  }
}

public struct Tldr: Decodable, Sendable, Equatable {
  /// The edition date, yyyy-MM-dd.
  public var date: String
  public var bulletsEn: [Bullet]
  public var bulletsVi: [Bullet]

  enum CodingKeys: String, CodingKey { case date, bulletsEn, bulletsVi }

  public init(date: String, bulletsEn: [Bullet], bulletsVi: [Bullet]) {
    self.date = date
    self.bulletsEn = bulletsEn
    self.bulletsVi = bulletsVi
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    date = try c.decodeIfPresent(String.self, forKey: .date) ?? ""
    bulletsEn = try c.decodeLossy(Bullet.self, forKey: .bulletsEn)
    bulletsVi = try c.decodeLossy(Bullet.self, forKey: .bulletsVi)
  }
}

public struct Bullet: Decodable, Sendable, Equatable {
  public var text: String
  public var itemIds: [String]
  public var imageUrl: String?
  public var imageItemId: String?

  enum CodingKeys: String, CodingKey { case text, itemIds, imageUrl, imageItemId }

  /// A bullet without text is dropped by the lossy array; a missing id list is empty.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    text = try c.decode(String.self, forKey: .text)
    itemIds = try c.decodeLossy(String.self, forKey: .itemIds)
    imageUrl = try c.decodeIfPresent(String.self, forKey: .imageUrl)
    imageItemId = try c.decodeIfPresent(String.self, forKey: .imageItemId)
  }

  public init(text: String, itemIds: [String], imageUrl: String? = nil, imageItemId: String? = nil) {
    self.text = text
    self.itemIds = itemIds
    self.imageUrl = imageUrl
    self.imageItemId = imageItemId
  }
}

public struct Day: Decodable, Sendable, Equatable {
  public var date: String
  public var items: [Item]
  public var categoryCounts: [String: Int]?
  /// The day's video per language, as the feed carries it. Nil when the feed
  /// has no `videos` field at all (an older server or a saved copy); a
  /// language with no video is nil inside.
  public var videos: DayVideos?

  enum CodingKeys: String, CodingKey { case date, items, categoryCounts, videos }

  /// A day without a date is dropped by the lossy array; a bad story is dropped alone.
  /// A `videos` field the app cannot read costs the day its video, never the day.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    date = try c.decode(String.self, forKey: .date)
    items = try c.decodeLossy(Item.self, forKey: .items)
    categoryCounts = try? c.decodeIfPresent([String: Int].self, forKey: .categoryCounts)
    videos = try? c.decodeIfPresent(DayVideos.self, forKey: .videos)
  }

  /// The day's video in `lang`. VI and EN never fall back to each other.
  public func video(in lang: Lang) -> BriefVideo? {
    guard let videos else { return nil }
    var video = (lang == .vi ? videos.vi : videos.en)?.brief
    video?.date = date
    return video
  }
}

/// `days[].videos`: `{en, vi}`, each a `{youtube_id, short_id, title}` or null.
public struct DayVideos: Decodable, Sendable, Equatable {
  struct Entry: Decodable, Sendable, Equatable {
    var youtubeId: String?
    var shortId: String?
    var title: String?

    /// A phone is portrait, so a Short wins over the 16:9 video, as in `BriefVideo.parse`.
    var brief: BriefVideo? {
      if let shortId, BriefVideo.isYoutubeId(shortId) { return BriefVideo(id: shortId, isShort: true, title: title) }
      if let youtubeId, BriefVideo.isYoutubeId(youtubeId) { return BriefVideo(id: youtubeId, isShort: false, title: title) }
      return nil
    }
  }

  var en: Entry?
  var vi: Entry?

  enum CodingKeys: String, CodingKey { case en, vi }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    en = try? c.decodeIfPresent(Entry.self, forKey: .en)
    vi = try? c.decodeIfPresent(Entry.self, forKey: .vi)
  }
}

public struct CategoryCount: Decodable, Sendable, Equatable, Identifiable {
  public var name: String
  public var count: Int
  public var id: String { name }
}

public struct TrendingTag: Decodable, Sendable, Equatable {
  public var tag: String
  public var count: Int
}

/// A story. The feed, /api/public and /api/story/:id share this shape;
/// fields one endpoint leaves out decode as nil or empty.
public struct Item: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var url: String
  public var title: String
  public var titleVi: String?
  public var summary: String?
  public var summaryVi: String?
  public var category: String?
  /// Seconds since the epoch.
  public var publishedAt: Int64?
  public var points: Int?
  public var comments: Int?
  public var rankScore: Double?
  public var sourceId: String?
  /// The language the source published in; nil when the server sent none.
  public var sourceLang: String?
  public var tags: [String]
  public var imageUrl: String?
  public var voteNet: Int?
  public var sources: [Source]
  public var permalink: String?
  /// The story's other pictures and videos, in the server's order. Empty when it sent none.
  public var media: [MediaAsset]

  enum CodingKeys: String, CodingKey {
    case id, url, title, titleVi, summary, summaryVi, category, publishedAt, points, comments
    case rankScore, sourceId, sourceLang, tags, imageUrl, voteNet, sources, permalink, mediaManifest
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    url = try c.decodeIfPresent(String.self, forKey: .url) ?? ""
    title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
    titleVi = try c.decodeIfPresent(String.self, forKey: .titleVi)
    summary = try c.decodeIfPresent(String.self, forKey: .summary)
    summaryVi = try c.decodeIfPresent(String.self, forKey: .summaryVi)
    category = try c.decodeIfPresent(String.self, forKey: .category)
    publishedAt = try c.decodeIfPresent(Int64.self, forKey: .publishedAt)
    points = try c.decodeIfPresent(Int.self, forKey: .points)
    comments = try c.decodeIfPresent(Int.self, forKey: .comments)
    rankScore = try c.decodeIfPresent(Double.self, forKey: .rankScore)
    sourceId = try c.decodeIfPresent(String.self, forKey: .sourceId)
    sourceLang = try c.decodeIfPresent(String.self, forKey: .sourceLang)
    tags = try c.decodeLossy(String.self, forKey: .tags)
    imageUrl = try c.decodeIfPresent(String.self, forKey: .imageUrl)
    voteNet = try c.decodeIfPresent(Int.self, forKey: .voteNet)
    sources = try c.decodeLossy(Source.self, forKey: .sources)
    permalink = try c.decodeIfPresent(String.self, forKey: .permalink)
    // A manifest the app cannot read costs the story its gallery, never the story.
    media = (try? c.decodeIfPresent(MediaManifest.self, forKey: .mediaManifest))?.assets ?? []
  }

  public var publishedDate: Date? {
    publishedAt.map { Date(timeIntervalSince1970: TimeInterval($0)) }
  }

  /// The title in `lang`, or nil when that language has none.
  public func title(in lang: Lang) -> String? {
    let value = lang == .vi ? titleVi : title
    return value?.isEmpty == false ? value : nil
  }
}

/// `media_manifest`: the story's pictures and videos.
struct MediaManifest: Decodable {
  var assets: [MediaAsset]

  enum CodingKeys: String, CodingKey { case assets }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    assets = try c.decodeLossy(MediaAsset.self, forKey: .assets)
  }
}

public struct MediaAsset: Decodable, Sendable, Equatable {
  /// "image" or "video".
  public var type: String
  public var url: String
  /// A video's still frame.
  public var posterUrl: String?
}

public struct Source: Decodable, Sendable, Equatable {
  public var kind: String
  public var author: String?
  /// Seconds since the epoch.
  public var postedAt: Int64?
  public var quote: String?
  /// Nil when the server could not canonicalise it or it was over the length cap.
  public var url: String?
}

/// GET /api/public
public struct PublicEdition: Decodable, Sendable, Equatable {
  public var tldr: Tldr?
  public var stories: [Item]
  public var updatedAt: Int64?
}
