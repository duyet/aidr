import Foundation

/// One day of the archive as the brief needs it: the digest and the day video,
/// both read from the same /date/YYYY-MM-DD.md answer.
public struct BriefDayData: Equatable, Sendable {
  public var day: ArchiveDay
  public var video: BriefVideo?

  public init(day: ArchiveDay, video: BriefVideo?) {
    self.day = day
    self.video = video
  }
}

/// The page that opens an older day: "Thứ Sáu, 27/11 · 54 tin".
public struct BriefDayHeader: Equatable, Sendable {
  /// yyyy-MM-dd
  public var date: String
  /// "Thứ Sáu, 27/11" or "Friday, Nov 27".
  public var title: String
  /// "54 tin" or "54 stories": every story the day ranked, not only the digest.
  public var detail: String
  public var count: Int
  /// Stories the brief shows for the day.
  public var shown: Int
  /// The day's first stories, previewed on the page with their pictures.
  public var top: [BriefStory] = []

  /// The whole line, for VoiceOver.
  public var line: String { "\(title) · \(detail)" }

  public static func make(
    date: String, count: Int, shown: Int, lang: Lang, top: [BriefStory] = []
  ) -> BriefDayHeader {
    BriefDayHeader(
      date: date, title: "\(weekday(date, lang: lang)), \(shortDate(date, lang: lang))",
      detail: ArchiveCalendar.storiesLabel(count, lang: lang), count: count, shown: shown,
      top: Array(top.prefix(BriefDeck.topCount)))
  }

  static func weekday(_ date: String, lang: Lang) -> String {
    guard let index = ArchiveCalendar.weekdayMon0(date) else { return date }
    return (lang == .vi ? ArchiveCalendar.weekdayLongVi : ArchiveCalendar.weekdayLongEn)[index]
  }

  /// "27/11" or "Nov 27".
  static func shortDate(_ date: String, lang: Lang) -> String {
    let bits = date.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 3, (1...12).contains(bits[1]) else { return date }
    return lang == .vi ? "\(bits[2])/\(bits[1])" : "\(ArchiveCalendar.monthShortEn[bits[1] - 1]) \(bits[2])"
  }

}

/// The pages of one older day: its opening page, the video when it has one,
/// then one page per digest bullet. Older days have no end page; the next
/// day's opening page closes them.
public struct BriefDaySection: Equatable, Sendable {
  public var date: String
  public var pages: [BriefPage]
  /// The cited story of each shown bullet, 8-character ids in page order.
  public var storyIds: [String]
}

public enum BriefDayBuilder {
  /// Nil when the day has no digest in `lang` (VI and EN never fall back to
  /// each other), so the brief skips it.
  ///
  /// `items` are the stories the day has already loaded, keyed by 8-character
  /// id. Until a story is loaded its page draws the gradient in the color of the
  /// category the day's ranked list gives it.
  public static func section(
    _ data: BriefDayData, items: [String: Item] = [:], lang: Lang, limit: Int = 8,
    withImages: Bool = true
  ) -> BriefDaySection? {
    let bullets = Array(data.day.digest.prefix(limit))
    guard !bullets.isEmpty else { return nil }
    let date = data.day.date
    let ranked = Dictionary(data.day.stories.map { ($0.storyId, $0) }, uniquingKeysWith: { first, _ in first })
    var stories: [BriefStory] = []
    for bullet in bullets {
      let item = bullet.storyId.flatMap { items[$0] }
      let category = item?.category ?? bullet.storyId.flatMap { ranked[$0]?.category }
      let tags = item?.tags ?? []
      let topic = tags.first ?? category
      var color: TopicColor?
      if let first = tags.first {
        color = Topic.color(forTag: first)
      } else if let category {
        color = Topic.color(forCategory: category)
      }
      let row = DigestRow(
        rank: bullet.rank, text: bullet.text, topic: topic, topicColor: color, tags: tags,
        thumbnail: item?.imageUrl.flatMap(URL.init(string:)), itemId: bullet.storyId, extraCount: 0)
      stories.append(
        BriefStory(
          day: date, row: row, position: bullet.rank, total: bullets.count,
          imageURL: withImages ? row.thumbnail : nil))
    }
    var pages: [BriefPage] = [
      .day(
        BriefDayHeader.make(
          date: date, count: data.day.total, shown: bullets.count, lang: lang, top: stories))
    ]
    if let video = data.video { pages.append(.video(video)) }
    pages += stories.map { BriefPage.story($0) }
    return BriefDaySection(date: date, pages: pages, storyIds: bullets.compactMap(\.storyId))
  }
}

/// Today's deck, the older days after it, and the closing page: every page of
/// the endless list, in order.
public struct BriefFlow: Equatable, Sendable {
  public struct Segment: Equatable, Sendable {
    public var date: String
    public var pages: [BriefPage]
  }

  public var segments: [Segment]
  public var tail: BriefTail?

  public init(deck: BriefDeck, past: [BriefDaySection], tail: BriefTail?) {
    var segments: [Segment] = []
    if !deck.isEmpty { segments.append(Segment(date: deck.date ?? "", pages: deck.pages)) }
    segments += past.map { Segment(date: $0.date, pages: $0.pages) }
    self.segments = segments
    self.tail = segments.isEmpty ? nil : tail
  }

  /// Every page once. A repeated id would break the scroll position, so a
  /// later page that repeats an earlier id is dropped.
  public var pages: [BriefPage] {
    var seen = Set<String>()
    var out: [BriefPage] = []
    for page in segments.flatMap(\.pages) + (tail.map { [BriefPage.tail($0)] } ?? []) where seen.insert(page.id).inserted {
      out.append(page)
    }
    return out
  }

  /// The day a page belongs to. The closing page belongs to the last day.
  public func date(of pageId: String) -> String? {
    if pageId == "tail" { return segments.last?.date }
    return segments.first { $0.pages.contains { $0.id == pageId } }?.date
  }

  /// The story that colors the backdrop of a page's day: the first with a
  /// picture, else the first. The closing page belongs to the last day.
  public func lead(of pageId: String) -> BriefStory? {
    let segment =
      pageId == "tail" ? segments.last : segments.first { $0.pages.contains { $0.id == pageId } }
    let stories: [BriefStory] = (segment?.pages ?? []).compactMap {
      if case .story(let story) = $0 { story } else { nil }
    }
    return stories.first { $0.imageURL != nil } ?? stories.first
  }

  /// Where a page sits inside its own day, for the progress bar. The closing
  /// page has none.
  public func progress(of pageId: String) -> (position: Int, total: Int)? {
    for segment in segments {
      if let index = segment.pages.firstIndex(where: { $0.id == pageId }) {
        return (index + 1, segment.pages.count)
      }
    }
    return nil
  }
}
