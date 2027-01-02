import Foundation

public enum Lang: String, Codable, Sendable {
  case en, vi

  public static func preferred(_ languages: [String] = Locale.preferredLanguages) -> Lang {
    languages.first?.lowercased().hasPrefix("vi") == true ? .vi : .en
  }
}

public struct Feed: Decodable, Sendable, Equatable {
  public var tldr: Tldr?
  public private(set) var days: [Day]
  public var categories: [CategoryCount]
  public var trending: [TrendingTag]
  public var trendingPosts: [TrendingPost]
  public var learnedKeywords: [String]
  public var totalStories: Int?
  public var updatedAt: Int64?
  public var hasMore: Bool?
  /// The short text of each story the brief leads with, by story id.
  public var briefCards: [String: BriefCard]
  public let itemsById: [String: Item]

  enum CodingKeys: String, CodingKey {
    case tldr, days, categories, trending, trendingPosts, learnedKeywords, totalStories, updatedAt, hasMore
    case briefCards
  }

  public static func == (lhs: Feed, rhs: Feed) -> Bool {
    lhs.tldr == rhs.tldr && lhs.days == rhs.days && lhs.categories == rhs.categories
      && lhs.trending == rhs.trending && lhs.trendingPosts == rhs.trendingPosts
      && lhs.learnedKeywords == rhs.learnedKeywords && lhs.totalStories == rhs.totalStories
      && lhs.updatedAt == rhs.updatedAt && lhs.hasMore == rhs.hasMore
      && lhs.briefCards == rhs.briefCards
  }

  /// A bad tldr, count or timestamp becomes nil; it never takes the stories down with it.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    tldr = try? c.decodeIfPresent(Tldr.self, forKey: .tldr)
    days = try c.decodeLossy(Day.self, forKey: .days)
    categories = try c.decodeLossy(CategoryCount.self, forKey: .categories)
    trending = try c.decodeLossy(TrendingTag.self, forKey: .trending)
    trendingPosts = try c.decodeLossy(TrendingPost.self, forKey: .trendingPosts)
    learnedKeywords = try c.decodeLossy(String.self, forKey: .learnedKeywords)
    totalStories = try? c.decodeIfPresent(Int.self, forKey: .totalStories)
    updatedAt = try? c.decodeIfPresent(Int64.self, forKey: .updatedAt)
    hasMore = try c.decodeIfPresent(Bool.self, forKey: .hasMore)
    let cards = try? c.decodeIfPresent([String: Lossy<BriefCard>].self, forKey: .briefCards)
    briefCards = (cards ?? [:]).compactMapValues(\.value)
    var byId: [String: Item] = [:]
    for day in days { for item in day.items where byId[item.id] == nil { byId[item.id] = item } }
    itemsById = byId
  }

  var storyCount: Int { days.reduce(0) { $0 + $1.items.count } }

  public var updatedDate: Date? {
    updatedAt.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) }
  }
}

public struct Tldr: Decodable, Sendable, Equatable {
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
  public var videos: DayVideos?

  enum CodingKeys: String, CodingKey { case date, items, categoryCounts, videos }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    date = try c.decode(String.self, forKey: .date)
    items = try c.decodeLossy(Item.self, forKey: .items)
    categoryCounts = try? c.decodeIfPresent([String: Int].self, forKey: .categoryCounts)
    videos = try? c.decodeIfPresent(DayVideos.self, forKey: .videos)
  }

  public func video(in lang: Lang) -> BriefVideo? {
    guard let videos else { return nil }
    var video = (lang == .vi ? videos.vi : videos.en)?.brief
    video?.date = date
    return video
  }
}

public struct DayVideos: Decodable, Sendable, Equatable {
  struct Entry: Decodable, Sendable, Equatable {
    var youtubeId: String?
    var shortId: String?
    var title: String?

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

public struct Item: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var url: String
  public var title: String
  public var titleVi: String?
  public var summary: String?
  public var summaryVi: String?
  public var summaryVeryShort: String?
  public var summaryVeryShortVi: String?
  public var summaryMedium: String?
  public var summaryMediumVi: String?
  public var summaryLengthsV: Int?
  public var category: String?
  public var publishedAt: Int64?
  public var points: Int?
  public var comments: Int?
  public var rankScore: Double?
  public var sourceId: String?
  public var sourceLang: String?
  public var tags: [String]
  public var imageUrl: String?
  /// Blog or post the picture belongs to, from the server. Never a CDN host.
  public var imageCredit: String?
  public var voteNet: Int?
  public var sources: [Source]
  public var permalink: String?
  public var media: [MediaAsset]
  /// Combined opens across the site, the extension and this app. Left out, or 0, when there is nothing to show.
  public var views: Int?

  enum CodingKeys: String, CodingKey {
    case id, url, title, titleVi, summary, summaryVi, summaryVeryShort, summaryVeryShortVi, summaryMedium
    case summaryMediumVi, summaryLengthsV, category, publishedAt, points, comments
    case rankScore, sourceId, sourceLang, tags, imageUrl, imageCredit, voteNet, sources, permalink, mediaManifest
    case views
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    url = try c.decodeIfPresent(String.self, forKey: .url) ?? ""
    title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
    titleVi = try c.decodeIfPresent(String.self, forKey: .titleVi)
    summary = try c.decodeIfPresent(String.self, forKey: .summary)
    summaryVi = try c.decodeIfPresent(String.self, forKey: .summaryVi)
    summaryVeryShort = try? c.decodeIfPresent(String.self, forKey: .summaryVeryShort)
    summaryVeryShortVi = try? c.decodeIfPresent(String.self, forKey: .summaryVeryShortVi)
    summaryMedium = try? c.decodeIfPresent(String.self, forKey: .summaryMedium)
    summaryMediumVi = try? c.decodeIfPresent(String.self, forKey: .summaryMediumVi)
    summaryLengthsV = try? c.decodeIfPresent(Int.self, forKey: .summaryLengthsV)
    category = try c.decodeIfPresent(String.self, forKey: .category)
    publishedAt = try c.decodeIfPresent(Int64.self, forKey: .publishedAt)
    points = try c.decodeIfPresent(Int.self, forKey: .points)
    comments = try c.decodeIfPresent(Int.self, forKey: .comments)
    rankScore = try c.decodeIfPresent(Double.self, forKey: .rankScore)
    sourceId = try c.decodeIfPresent(String.self, forKey: .sourceId)
    sourceLang = try c.decodeIfPresent(String.self, forKey: .sourceLang)
    tags = try c.decodeLossy(String.self, forKey: .tags)
    imageUrl = try c.decodeIfPresent(String.self, forKey: .imageUrl)
    imageCredit = try c.decodeIfPresent(String.self, forKey: .imageCredit)
    voteNet = try c.decodeIfPresent(Int.self, forKey: .voteNet)
    sources = try c.decodeLossy(Source.self, forKey: .sources)
    permalink = try c.decodeIfPresent(String.self, forKey: .permalink)
    media = (try? c.decodeIfPresent(MediaManifest.self, forKey: .mediaManifest))?.assets ?? []
    // A bad value must not drop the story. Missing and zero both show nothing.
    views = try? c.decodeIfPresent(Int.self, forKey: .views)
  }

  public var publishedDate: Date? {
    publishedAt.map { Date(timeIntervalSince1970: TimeInterval($0)) }
  }

  public func title(in lang: Lang) -> String? {
    let value = lang == .vi ? titleVi : title
    return value?.isEmpty == false ? value : nil
  }
}

struct MediaManifest: Decodable {
  var assets: [MediaAsset]

  enum CodingKeys: String, CodingKey { case assets }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    assets = try c.decodeLossy(MediaAsset.self, forKey: .assets)
  }
}

public struct MediaAsset: Decodable, Sendable, Equatable {
  public var type: String
  public var url: String
  public var posterUrl: String?
}

public struct Source: Decodable, Sendable, Equatable {
  public var kind: String
  public var author: String?
  public var postedAt: Int64?
  public var quote: String?
  public var url: String?
}

public struct PublicEdition: Decodable, Sendable, Equatable {
  public var tldr: Tldr?
  public var stories: [Item]
  public var updatedAt: Int64?
}
