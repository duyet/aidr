import Foundation

/// How Today words its day heading, update line and row meta. Ports of
/// formatDayHeading, timeAgo and publisherHost in apps/web/src/lib.
public enum TodayFormat {
  static func locale(_ lang: Lang) -> Locale { Locale(identifier: lang == .vi ? "vi_VN" : "en_US") }

  /// "Thứ Bảy, 28 thg 11, 2026" or "Saturday, Nov 28, 2026" for a yyyy-MM-dd
  /// edition date; nil when the date does not parse.
  public static func dayHeading(_ date: String, lang: Lang) -> String? {
    guard let value = EditionDate.parse(date) else { return nil }
    let formatter = DateFormatter()
    formatter.locale = locale(lang)
    formatter.timeZone = .gmt
    formatter.formattingContext = .beginningOfSentence
    // The web's toLocaleDateString order: no "ngày" before the day in VI.
    formatter.dateFormat = lang == .vi ? "EEEE, d MMM, y" : "EEEE, MMM d, y"
    return formatter.string(from: value)
  }

  /// "Thứ Tư, 9 tháng 12" / "Wednesday, December 9": the page title, no year.
  public static func dayTitle(_ date: String, lang: Lang) -> String? {
    guard let value = EditionDate.parse(date) else { return nil }
    let formatter = DateFormatter()
    formatter.locale = locale(lang)
    formatter.timeZone = .gmt
    formatter.formattingContext = .beginningOfSentence
    formatter.dateFormat = lang == .vi ? "EEEE, d MMMM" : "EEEE, MMMM d"
    return formatter.string(from: value)
  }

  /// "9 phút trước" / "9m ago"; `short` drops the "trước" / "ago": "9 giờ" / "9h".
  public static func ago(_ date: Date, now: Date, lang: Lang, short: Bool = false) -> String {
    let seconds = max(0, Int(now.timeIntervalSince(date)))
    let unit: (value: Int, vi: String, en: String)
    if seconds < 3600 {
      unit = (max(1, seconds / 60), "phút", "m")
    } else if seconds < 86400 {
      unit = (seconds / 3600, "giờ", "h")
    } else {
      unit = (seconds / 86400, "ngày", "d")
    }
    switch (lang, short) {
    case (.vi, true): return "\(unit.value) \(unit.vi)"
    case (.vi, false): return "\(unit.value) \(unit.vi) trước"
    case (.en, true): return "\(unit.value)\(unit.en)"
    case (.en, false): return "\(unit.value)\(unit.en) ago"
    }
  }

  /// "36 tin · cập nhật 9 phút trước" / "36 stories · updated 9m ago". Offline,
  /// the count alone: the offline note above it already says when the copy is from.
  /// With `inBrief`: "65 stories · 14 in the brief · updated 9m ago".
  public static func summary(
    count: Int, onTopics: Int? = nil, inBrief: Int? = nil, updatedAt: Date?, offline: Bool = false, now: Date,
    lang: Lang
  ) -> String {
    var parts = [lang == .vi ? "\(count) tin" : "\(count) \(count == 1 ? "story" : "stories")"]
    // "Only my topics" is on: how many of them the lists under the brief keep.
    if let onTopics { parts.append(lang == .vi ? "\(onTopics) về chủ đề của bạn" : "\(onTopics) on your topics") }
    if let inBrief, inBrief > 0 { parts.append(lang == .vi ? "\(inBrief) trong bản tin" : "\(inBrief) in the brief") }
    if let updatedAt, !offline {
      let ago = ago(updatedAt, now: now, lang: lang)
      parts.append(lang == .vi ? "cập nhật \(ago)" : "updated \(ago)")
    }
    return parts.joined(separator: " · ")
  }

  /// A row's meta line: "Chính sách · The Verge · 2 giờ" / "Regulation · The Verge · 2h".
  /// The category reads in the reader's language; the filter keeps the feed's own name.
  public static func rowMeta(_ item: Item, now: Date, lang: Lang) -> String {
    rowMetaParts(item, now: now, lang: lang).text
  }

  /// The parts of a row's meta line, for the view that draws the source's mark.
  public static func rowMetaParts(_ item: Item, now: Date, lang: Lang) -> RowMeta {
    let category = item.category.flatMap { $0.isEmpty ? nil : $0 }
    return RowMeta(
      topic: category.map { Topic.label($0, lang: lang) },
      topicColor: category.map { Topic.color(forCategory: $0) },
      source: SourceMarks.mark(url: item.url),
      age: item.publishedDate.map { ago($0, now: now, lang: lang, short: true) })
  }

  /// The publisher's host without "www.", as the web's meta line shows it.
  public static func host(_ url: String) -> String? {
    guard let host = URL(string: url)?.host(percentEncoded: false), !host.isEmpty else { return nil }
    return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
  }
}

/// One meta line: the topic, then the source (its mark and name), then the age.
/// Every list row and the Feed page draw it the same way (DESIGN.md §4, Components).
public struct RowMeta: Equatable, Sendable {
  /// The category in the reader's language. Nil when the story has none.
  public var topic: String?
  public var topicColor: TopicColor?
  public var source: SourceMark?
  /// "2h", "2 giờ".
  public var age: String?

  public init(topic: String? = nil, topicColor: TopicColor? = nil, source: SourceMark? = nil, age: String? = nil) {
    self.topic = topic
    self.topicColor = topicColor
    self.source = source
    self.age = age
  }

  /// "Regulation · The Verge · 2h", what VoiceOver and the plain-text callers read.
  public var text: String {
    [topic, source?.name, age].compactMap { $0 }.joined(separator: " · ")
  }
}

/// A story that has a title in the reader's language.
public struct TodayStory: Identifiable, Equatable, Sendable {
  public let item: Item
  public let title: String
  /// The summary from the reader's language column, never the other one.
  public let summary: String?
  /// The other language's title, for the bilingual view; nil when it is
  /// missing or the same as `title`.
  public let secondTitle: String?

  public init(item: Item, title: String, summary: String? = nil, secondTitle: String? = nil) {
    self.item = item
    self.title = title
    self.summary = summary
    self.secondTitle = secondTitle
  }

  public var id: String { item.id }
}

/// A category chip: the name as the feed spells it and how many of today's
/// stories carry it.
public struct TodayChip: Identifiable, Equatable, Sendable {
  public let name: String
  public let count: Int

  public init(name: String, count: Int) {
    self.name = name
    self.count = count
  }

  public var id: String { name }
}

public enum TodayStories {
  /// Today's stories in feed rank order. A story with no title in `lang` is
  /// left out: VI and EN never stand in for each other.
  public static func visible(_ items: [Item], lang: Lang, bilingual: Bool = false) -> [TodayStory] {
    items.compactMap { item in
      guard let title = item.title(in: lang) else { return nil }
      let summary = (lang == .vi ? item.summaryVi : item.summary)?.trimmingCharacters(in: .whitespacesAndNewlines)
      let other = bilingual ? item.title(in: lang == .vi ? .en : .vi) : nil
      return TodayStory(
        item: item, title: title,
        summary: summary?.isEmpty == false ? summary : nil,
        secondTitle: other == title ? nil : other)
    }
  }

  /// The newest day the feed holds: its date and its stories.
  public static func today(_ feed: Feed, lang: Lang, bilingual: Bool = false) -> (date: String?, stories: [TodayStory]) {
    let day = feed.days.first
    return (day?.date ?? feed.tldr?.date, visible(day?.items ?? [], lang: lang, bilingual: bilingual))
  }

  /// The stories Today puts in front of the reader: the newest day's, then the
  /// ones the brief cites from earlier days. The brief covers the last day of
  /// news and the calendar day starts at midnight in the audience zone, so
  /// just after midnight the day holds a handful of stories while the brief
  /// still cites yesterday's. Topic counts and tag chips count this set, never
  /// the new day alone.
  public static func scope(_ feed: Feed, lang: Lang, bilingual: Bool = false) -> [TodayStory] {
    let day = today(feed, lang: lang, bilingual: bilingual).stories
    var seen = Set(day.map(\.id))
    var cited: [Item] = []
    for row in TodayDigest.unique(TodayDigest.rows(feed, lang: lang)) {
      guard let id = row.itemId, let item = feed.itemsById[id], seen.insert(id).inserted else { continue }
      cited.append(item)
    }
    return day + visible(cited, lang: lang, bilingual: bilingual)
  }

  /// The web's tag filter: the story is tagged with it, or its title says it.
  public static func hasTag(_ item: Item, _ tag: String) -> Bool {
    let needle = tag.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !needle.isEmpty else { return false }
    return item.tags.contains { $0.lowercased() == needle }
      || item.title.lowercased().contains(needle)
      || (item.titleVi?.lowercased().contains(needle) ?? false)
  }

  /// Trending tags that match at least `atLeast` of today's stories, with how many.
  public static func tagChips(
    _ trending: [TrendingTag], stories: [TodayStory], limit: Int = 12, atLeast: Int = 1
  ) -> [TodayChip] {
    var seen = Set<String>()
    var out: [TodayChip] = []
    for entry in trending {
      let key = entry.tag.lowercased()
      guard seen.insert(key).inserted else { continue }
      let count = stories.filter { hasTag($0.item, entry.tag) }.count
      if count >= max(1, atLeast) { out.append(TodayChip(name: entry.tag, count: count)) }
      if out.count == limit { break }
    }
    return out
  }

  /// How many of `stories` each interest covers, for the topic sheet's chips.
  /// Every interest is there, with 0 when none of the stories is about it.
  public static func interestCounts(_ stories: [TodayStory]) -> [ReaderInterest: Int] {
    Dictionary(uniqueKeysWithValues: ReaderInterest.allCases.map { interest in
      (interest, stories.filter { interest.matches($0.item) }.count)
    })
  }

  /// The topics the display sheet offers: every one the reader can pick, in
  /// table order, those with a story today first and the rest after. A topic
  /// with nothing today is still a choice, so the reader can set interests
  /// the day does not cover (owner's TestFlight note, build 502).
  public static func offeredInterests(_ counts: [ReaderInterest: Int]) -> [ReaderInterest] {
    let all = ReaderInterest.allCases
    return all.filter { (counts[$0] ?? 0) > 0 } + all.filter { (counts[$0] ?? 0) == 0 }
  }

  public static func filter(
    _ stories: [TodayStory], interests: Set<ReaderInterest> = [], tag: String? = nil
  ) -> [TodayStory] {
    stories.filter { matches($0.item, interests: interests, tag: tag) }
  }

  /// The story is about one of `interests` (any, when there are none) and
  /// carries `tag` when one is given.
  public static func matches(_ item: Item, interests: Set<ReaderInterest>, tag: String?) -> Bool {
    if !interests.isEmpty, !Personalize.matches(item, interests) { return false }
    if let tag, !hasTag(item, tag) { return false }
    return true
  }
}

/// The story on either side of the one on screen, in the list that opened it.
public enum StoryNeighbors {
  public static func adjacent(_ id: String, in ids: [String], step: Int) -> String? {
    guard step != 0, let index = ids.firstIndex(of: id) else { return nil }
    let next = index + step
    guard ids.indices.contains(next) else { return nil }
    return ids[next]
  }
}

/// One choice of the display sheet's "Stories in the brief" control. The
/// choices come from the brief the day has: a 14-row brief offers 8, 12 and
/// "All 14", never a 16 it cannot fill, and a brief of 8 rows or fewer offers none.
public struct BriefLength: Identifiable, Equatable, Sendable {
  /// The digest count it saves, one of `TodayDigest.steps`.
  public let count: Int
  /// The rows the brief then shows.
  public let rows: Int
  /// The last choice: the whole brief.
  public let isAll: Bool

  public var id: Int { count }

  public init(count: Int, rows: Int, isAll: Bool) {
    self.count = count
    self.rows = rows
    self.isAll = isAll
  }

  /// The choices for a brief of `total` rows: each step shorter than the
  /// brief, then the whole brief, which saves the last step.
  public static func choices(rows total: Int, steps: [Int] = TodayDigest.steps) -> [BriefLength] {
    guard let whole = steps.last else { return [] }
    let shorter = steps.dropLast().filter { $0 < total }
    guard !shorter.isEmpty else { return [] }
    return shorter.map { BriefLength(count: $0, rows: $0, isAll: false) }
      + [BriefLength(count: whole, rows: min(total, whole), isAll: true)]
  }

  /// The choice a digest count of `count` lands on: its own step, else the
  /// whole brief (a 12 over a 10-row brief shows all 10).
  public static func chosen(_ count: Int, in choices: [BriefLength]) -> BriefLength? {
    choices.first { !$0.isAll && $0.count == count } ?? choices.last
  }
}

public enum TodayDigest {
  /// "Show more" steps: 8, then 12, then 16 rows.
  public static let steps = [8, 12, 16]

  public static func next(after limit: Int) -> Int {
    steps.first { $0 > limit } ?? limit
  }
  /// Rows with each story once: a bullet that cites a story an earlier row
  /// already cited is skipped. A bullet that cites none always stays.
  public static func unique(_ rows: [DigestRow]) -> [DigestRow] {
    var seen = Set<String>()
    return rows.filter { row in
      guard let id = row.itemId, !id.isEmpty else { return true }
      return seen.insert(id).inserted
    }
  }

  /// The rows the brief draws: each story once, with the chosen tag, up to `limit`.
  public static func shown(_ feed: Feed, lang: Lang, tag: String?, limit: Int) -> [DigestRow] {
    Array(unique(rows(feed, lang: lang, tag: tag)).prefix(limit))
  }

  /// Up to 16 digest rows; with a tag, only the rows whose first cited story
  /// carries it. Rows keep the rank they have in the whole digest. The reader's
  /// topics never narrow the brief: it is the same for everyone.
  public static func rows(_ feed: Feed, lang: Lang, tag: String? = nil) -> [DigestRow] {
    let all = Digest.rows(feed, lang: lang, limit: steps.last ?? 16)
    guard let tag else { return all }
    let items = feed.itemsById
    return all.filter { row in
      guard let id = row.itemId, let item = items[id] else { return false }
      return TodayStories.hasTag(item, tag)
    }
  }
}
