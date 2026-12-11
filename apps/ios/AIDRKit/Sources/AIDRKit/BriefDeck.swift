import Foundation

public struct BriefCover: Equatable, Sendable {
  /// The edition date, yyyy-MM-dd.
  public var date: String
  public var day: String
  /// "THỨ BẢY · THÁNG 11 2026"
  public var line: String
  public var storyCount: Int
  public var minutes: Int
  /// The day's first stories, which the cover previews with their pictures.
  /// Each one is also a story page of the deck, so a tap has somewhere to go.
  public var top: [BriefStory] = []
  /// "Only my topics" left no story of the day.
  public var noTopicMatch = false
}

public struct BriefStory: Equatable, Sendable, Identifiable {
  /// The edition date for a page of an older day. Nil on today's deck.
  public var day: String?
  public var row: DigestRow
  /// 1-based.
  public var position: Int
  public var total: Int
  /// Nil draws the topic-colored gradient.
  public var imageURL: URL?
  /// The publisher's host of the cited story, "theverge.com"; nil until it is known.
  public var host: String?
  /// When the cited story was published; nil until it is known.
  public var publishedAt: Date?
  /// The cited story's sources, as the story's sources sheet lists them. Empty until it is known.
  public var sources: [StorySourceRow] = []
  public var moreSources: [StorySourceRow] = []
  /// Moved up past its rank because it is about one of the reader's interests.
  public var forYou = false

  public var id: Int { position }

  /// The page id of this story in the endless list.
  public var pageId: String { BriefPage.story(self).id }

  /// The small copy under the page: the site's /api/thumb when the story has an
  /// id (it needs 48 pixels and the thumbnail is 144), else the picture itself.
  public func backdropURL(base: URL) -> URL? {
    guard let imageURL else { return nil }
    return ThumbURL.url(base: base, itemId: row.itemId ?? "", image: imageURL.absoluteString) ?? imageURL
  }
}

/// What the last page of the endless list says while older days load.
public enum BriefTail: Equatable, Sendable {
  case loading
  /// The next day could not be loaded. The reader can retry.
  case failed
  /// The archive has nothing older.
  case start
}

public enum BriefPage: Equatable, Sendable, Identifiable {
  case cover(BriefCover)
  case video(BriefVideo)
  case story(BriefStory)
  case end
  /// The page that opens an older day.
  case day(BriefDayHeader)
  case tail(BriefTail)

  /// Unique across every day in the list: scroll positions are page ids.
  public var id: String {
    switch self {
    case .cover: "cover"
    case .video(let video): video.date.isEmpty ? "video" : "video-\(video.date)"
    case .story(let story): story.day.map { "story-\($0)-\(story.position)" } ?? "story-\(story.position)"
    case .end: "end"
    case .day(let header): "day-\(header.date)"
    case .tail: "tail"
    }
  }
}

/// The swipeable brief: cover, the day video when there is one, one page per
/// digest bullet, then the end page. Empty when the language has no digest.
public struct BriefDeck: Equatable, Sendable {
  public var pages: [BriefPage]
  public var date: String?
  /// The feed's learned keywords, for highlights.
  public var learned: [String]

  public var isEmpty: Bool { pages.isEmpty }

  /// Stories a cover or day page previews at most. The page shows fewer when
  /// the screen or the text size leaves no room for more.
  public static let topCount = 4

  public init(pages: [BriefPage], date: String?, learned: [String]) {
    self.pages = pages
    self.date = date
    self.learned = learned
  }

  /// With `interests` the story pages after the top `Personalize.keepTop`
  /// put the reader's topics first. Each story keeps its rank as `position`,
  /// so page ids do not change; the cover still previews the top stories.
  /// With `onlyMyTopics` as well, every other story is left out, the top ones
  /// included, and the cover counts and previews what is left.
  public static func build(
    feed: Feed, lang: Lang, video: BriefVideo? = nil, limit: Int = 8, withImages: Bool = true,
    interests: Set<ReaderInterest> = [], onlyMyTopics: Bool = false
  ) -> BriefDeck {
    let rows = Digest.rows(feed, lang: lang, limit: limit)
    guard !rows.isEmpty, let tldr = feed.tldr else {
      return BriefDeck(pages: [], date: feed.tldr?.date, learned: [])
    }
    let parts = EditionDate.parts(tldr.date, lang: lang)
    let items = feed.itemsById
    var stories = rows.map { row -> BriefStory in
      let item = row.itemId.flatMap { items[$0] }
      return BriefStory(
        day: nil, row: row, position: row.rank, total: rows.count,
        imageURL: withImages ? row.thumbnail : nil, host: item.flatMap { TodayFormat.host($0.url) },
        publishedAt: item?.publishedDate, sources: item.map { StoryDetail.sources($0).main } ?? [],
        moreSources: item.map { StoryDetail.sources($0).more } ?? [])
    }
    let item: (BriefStory) -> Item? = { story in story.row.itemId.flatMap { items[$0] } }
    let filtered = onlyMyTopics && !interests.isEmpty
    if filtered {
      stories = stories.filter { item($0).map { Personalize.matches($0, interests) } ?? false }
      for index in stories.indices { stories[index].total = stories.count }
    }
    let cover = BriefCover(
      date: tldr.date, day: parts?.day ?? "", line: parts?.line ?? tldr.date,
      storyCount: stories.count, minutes: readMinutes(stories.map(\.row)),
      top: Array(stories.prefix(topCount)), noTopicMatch: filtered && stories.isEmpty)
    var pages: [BriefPage] = [.cover(cover)]
    if let video { pages.append(.video(video)) }
    pages += Personalize.order(stories, interests: interests, item: item).enumerated().map { index, story in
      var page = story
      // A filtered deck keeps rank order, so no story was moved up.
      page.forYou = !filtered && index >= Personalize.keepTop && (item(story).map { Personalize.matches($0, interests) } ?? false)
      return BriefPage.story(page)
    }
    pages.append(.end)
    return BriefDeck(pages: pages, date: tldr.date, learned: feed.learnedKeywords)
  }

  /// About 180 words a minute, never under 1.
  static func readMinutes(_ rows: [DigestRow]) -> Int {
    let words = rows.reduce(0) { $0 + $1.text.split(whereSeparator: \.isWhitespace).count }
    return max(1, Int((Double(words) / 180).rounded(.up)))
  }

  /// The first sentence, cut at a word when it runs past `maxLength`.
  public static func teaser(_ text: String, maxLength: Int = 150) -> String? {
    let flat = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !flat.isEmpty else { return nil }
    var sentence = flat
    if let stop = flat.range(of: ". ") { sentence = String(flat[..<stop.lowerBound]) }
    guard sentence.count > maxLength else { return sentence }
    let cut = sentence.prefix(maxLength)
    let words = cut.lastIndex(of: " ").map { String(cut[..<$0]) } ?? String(cut)
    return words + "…"
  }

  /// The public day page, in the reader's language.
  public static func shareURL(date: String, lang: Lang) -> URL? {
    URL(string: "https://aidr.today/date/\(date)?lang=\(lang.rawValue)")
  }
}
