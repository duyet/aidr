import Foundation

public struct BriefCover: Equatable, Sendable {
  public var date: String
  public var day: String
  public var line: String
  public var storyCount: Int
  public var minutes: Int
  public var top: [BriefStory] = []
}

public struct BriefStory: Equatable, Sendable, Identifiable {
  public var day: String?
  public var row: DigestRow
  public var position: Int
  public var total: Int
  public var imageURL: URL?
  public var host: String?
  public var publishedAt: Date?
  public var sources: [StorySourceRow] = []
  public var moreSources: [StorySourceRow] = []
  public var voteNet: Int?
  public var forYou = false

  public var id: Int { position }

  public var pageId: String { BriefPage.story(self).id }

  public func backdropURL(base: URL) -> URL? {
    guard let imageURL else { return nil }
    return ThumbURL.url(base: base, itemId: row.itemId ?? "", image: imageURL.absoluteString) ?? imageURL
  }
}

public enum BriefTail: Equatable, Sendable {
  case loading
  case failed
  case start
}

public enum BriefPage: Equatable, Sendable, Identifiable {
  case cover(BriefCover)
  case video(BriefVideo)
  case story(BriefStory)
  case end
  case day(BriefDayHeader)
  case tail(BriefTail)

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

public struct BriefDeck: Equatable, Sendable {
  public var pages: [BriefPage]
  public var date: String?
  public var learned: [String]

  public var isEmpty: Bool { pages.isEmpty }

  /// The cover holds this many. A phone draws up to `phoneTopCount`, an iPad all that fit.
  public static let topCount = 8
  public static let phoneTopCount = 4

  public init(pages: [BriefPage], date: String?, learned: [String]) {
    self.pages = pages
    self.date = date
    self.learned = learned
  }

  public static func build(
    feed: Feed, lang: Lang, video: BriefVideo? = nil, limit: Int = 8, withImages: Bool = true,
    interests: Set<ReaderInterest> = [], taste: TasteProfile = .empty, day: Int = 0
  ) -> BriefDeck {
    let rows = Digest.rows(feed, lang: lang, limit: limit)
    guard !rows.isEmpty, let tldr = feed.tldr else {
      return BriefDeck(pages: [], date: feed.tldr?.date, learned: [])
    }
    let parts = EditionDate.parts(tldr.date, lang: lang)
    let items = feed.itemsById
    let stories = rows.map { row -> BriefStory in
      let item = row.itemId.flatMap { items[$0] }
      return BriefStory(
        day: nil, row: row, position: row.rank, total: rows.count,
        imageURL: withImages ? row.thumbnail : nil, host: item.flatMap { TodayFormat.host($0.url) },
        publishedAt: item?.publishedDate, sources: item.map { StoryDetail.sources($0).main } ?? [],
        moreSources: item.map { StoryDetail.sources($0).more } ?? [], voteNet: item?.voteNet)
    }
    let cover = BriefCover(
      date: tldr.date, day: parts?.day ?? "", line: parts?.line ?? tldr.date,
      storyCount: rows.count, minutes: readMinutes(rows),
      top: Array(stories.prefix(topCount)))
    var pages: [BriefPage] = [.cover(cover)]
    if let video { pages.append(.video(video)) }
    let item: (BriefStory) -> Item? = { story in story.row.itemId.flatMap { items[$0] } }
    var learned = taste
    learned.hidden = []
    pages += Personalize.order(stories, interests: interests, taste: learned, day: day, item: item).enumerated().map { index, story in
      var page = story
      page.forYou = index >= Personalize.keepTop && (item(story).map { Personalize.matches($0, interests) } ?? false)
      return BriefPage.story(page)
    }
    pages.append(.end)
    return BriefDeck(pages: pages, date: tldr.date, learned: feed.learnedKeywords)
  }

  static func readMinutes(_ rows: [DigestRow]) -> Int {
    let words = rows.reduce(0) { total, row in
      let shown = [row.headline, row.card?.summary ?? ""]
      return total + shown.reduce(0) { $0 + $1.split(whereSeparator: \.isWhitespace).count }
    }
    return max(1, Int((Double(words) / 180).rounded(.up)))
  }

  public static func teaser(_ text: String, maxLength: Int = 150) -> String? {
    let flat = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !flat.isEmpty else { return nil }
    var sentence = flat
    if let stop = sentenceEnd(flat) { sentence = String(flat[..<stop]) }
    guard sentence.count > maxLength else { return sentence }
    let cut = sentence.prefix(maxLength)
    let words = cut.lastIndex(of: " ").map { String(cut[..<$0]) } ?? String(cut)
    return words + "…"
  }

  /// The first ". " that ends a sentence, so "Jan. 1", "U.S. rules" and "Inc. said" stay whole.
  private static func sentenceEnd(_ text: String) -> String.Index? {
    var from = text.startIndex
    while let stop = text.range(of: ". ", range: from..<text.endIndex) {
      let word = text[..<stop.lowerBound].split(separator: " ").last ?? ""
      let next = text[stop.upperBound...].first
      let goesOn = next.map { $0.isNumber || $0.isLowercase } ?? false
      let initials = word.count <= 5 && word.contains(".") && !word.contains(where: \.isNumber)
      if !goesOn && !initials { return stop.lowerBound }
      from = stop.upperBound
    }
    return nil
  }

  public static func shareURL(date: String, lang: Lang) -> URL? {
    URL(string: "https://aidr.today/date/\(date)?lang=\(lang.rawValue)")
  }
}
