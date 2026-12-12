import Foundation

public struct BriefDayData: Equatable, Sendable {
  public var day: ArchiveDay
  public var video: BriefVideo?

  public init(day: ArchiveDay, video: BriefVideo?) {
    self.day = day
    self.video = video
  }
}

public struct BriefDayHeader: Equatable, Sendable {
  public var date: String
  public var title: String
  public var detail: String
  public var count: Int
  public var shown: Int
  public var top: [BriefStory] = []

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

  static func shortDate(_ date: String, lang: Lang) -> String {
    let bits = date.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 3, (1...12).contains(bits[1]) else { return date }
    return lang == .vi ? "\(bits[2])/\(bits[1])" : "\(ArchiveCalendar.monthShortEn[bits[1] - 1]) \(bits[2])"
  }

}

public struct BriefDaySection: Equatable, Sendable {
  public var date: String
  public var pages: [BriefPage]
  public var storyIds: [String]
}

public enum BriefDayBuilder {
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
        thumbnail: item?.imageUrl.flatMap(URL.init(string:)), itemId: bullet.storyId, extraCount: 0,
        category: category)
      stories.append(
        BriefStory(
          day: date, row: row, position: bullet.rank, total: bullets.count,
          imageURL: withImages ? row.thumbnail : nil, host: item.flatMap { TodayFormat.host($0.url) },
          publishedAt: item?.publishedDate, sources: item.map { StoryDetail.sources($0).main } ?? [],
          moreSources: item.map { StoryDetail.sources($0).more } ?? []))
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

  public var pages: [BriefPage] {
    var seen = Set<String>()
    var out: [BriefPage] = []
    for page in segments.flatMap(\.pages) + (tail.map { [BriefPage.tail($0)] } ?? []) where seen.insert(page.id).inserted {
      out.append(page)
    }
    return out
  }

  public func date(of pageId: String) -> String? {
    if pageId == "tail" { return segments.last?.date }
    return segments.first { $0.pages.contains { $0.id == pageId } }?.date
  }

  public func progress(of pageId: String) -> (position: Int, total: Int)? {
    for segment in segments {
      if let index = segment.pages.firstIndex(where: { $0.id == pageId }) {
        return (index + 1, segment.pages.count)
      }
    }
    return nil
  }
}
