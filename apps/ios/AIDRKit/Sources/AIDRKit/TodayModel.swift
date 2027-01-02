import Foundation

public enum TodayFormat {
  static func locale(_ lang: Lang) -> Locale { Locale(identifier: lang == .vi ? "vi_VN" : "en_US") }

  public static func dayHeading(_ date: String, lang: Lang) -> String? {
    guard let value = EditionDate.parse(date) else { return nil }
    let formatter = DateFormatter()
    formatter.locale = locale(lang)
    formatter.timeZone = .gmt
    formatter.formattingContext = .beginningOfSentence
    formatter.dateFormat = lang == .vi ? "EEEE, d MMM, y" : "EEEE, MMM d, y"
    return formatter.string(from: value)
  }

  public static func dayTitle(_ date: String, lang: Lang) -> String? {
    guard let value = EditionDate.parse(date) else { return nil }
    let formatter = DateFormatter()
    formatter.locale = locale(lang)
    formatter.timeZone = .gmt
    formatter.formattingContext = .beginningOfSentence
    formatter.dateFormat = lang == .vi ? "EEEE, d MMMM" : "EEEE, MMMM d"
    return formatter.string(from: value)
  }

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

  public static func summary(
    count: Int, onTopics: Int? = nil, inBrief: Int? = nil, updatedAt: Date?, offline: Bool = false, now: Date,
    lang: Lang
  ) -> String {
    var parts = [lang == .vi ? "\(count) tin" : "\(count) \(count == 1 ? "story" : "stories")"]
    if let onTopics { parts.append(lang == .vi ? "\(onTopics) về chủ đề của bạn" : "\(onTopics) on your topics") }
    if let inBrief, inBrief > 0 { parts.append(lang == .vi ? "\(inBrief) trong bản tin" : "\(inBrief) in the brief") }
    if let updatedAt, !offline {
      let ago = ago(updatedAt, now: now, lang: lang)
      parts.append(lang == .vi ? "cập nhật \(ago)" : "updated \(ago)")
    }
    return parts.joined(separator: " · ")
  }

  public static func rowMeta(_ item: Item, now: Date, lang: Lang) -> String {
    rowMetaParts(item, now: now, lang: lang).text
  }

  public static func rowMetaParts(_ item: Item, now: Date, lang: Lang) -> RowMeta {
    let category = item.category.flatMap { $0.isEmpty ? nil : $0 }
    return RowMeta(
      topic: category.map { Topic.label($0, lang: lang) },
      topicColor: category.map { Topic.color(forCategory: $0) },
      source: SourceMarks.mark(url: item.url),
      age: item.publishedDate.map { ago($0, now: now, lang: lang, short: true) },
      viewText: ViewCountFormat.short(item.views ?? 0, lang: lang),
      viewLabel: ViewCountFormat.full(item.views ?? 0, lang: lang))
  }

  public static func host(_ url: String) -> String? {
    guard let host = URL(string: url)?.host(percentEncoded: false), !host.isEmpty else { return nil }
    return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
  }
}

public struct RowMeta: Equatable, Sendable {
  public var topic: String?
  public var topicColor: TopicColor?
  public var source: SourceMark?
  public var age: String?
  /// Short count for a tight row. Nil shows nothing.
  public var viewText: String?
  /// Full count, never abbreviated. The row's accessible name uses this.
  public var viewLabel: String?

  public init(
    topic: String? = nil, topicColor: TopicColor? = nil, source: SourceMark? = nil, age: String? = nil,
    viewText: String? = nil, viewLabel: String? = nil
  ) {
    self.topic = topic
    self.topicColor = topicColor
    self.source = source
    self.age = age
    self.viewText = viewText
    self.viewLabel = viewLabel
  }

  public var text: String {
    [topic, source?.name, age, viewLabel ?? viewText].compactMap { $0 }.joined(separator: " · ")
  }
}

public struct TodayStory: Identifiable, Equatable, Sendable {
  public let item: Item
  public let title: String
  public let summary: String?
  public let secondTitle: String?

  public init(item: Item, title: String, summary: String? = nil, secondTitle: String? = nil) {
    self.item = item
    self.title = title
    self.summary = summary
    self.secondTitle = secondTitle
  }

  public var id: String { item.id }
}

public struct TodayChip: Identifiable, Equatable, Sendable {
  public let name: String
  public let count: Int

  public init(name: String, count: Int) {
    self.name = name
    self.count = count
  }

  public var id: String { name }
}

public struct InterestOffer: Equatable, Sendable {
  public let shown: [ReaderInterest]
  public let more: [ReaderInterest]

  public init(shown: [ReaderInterest], more: [ReaderInterest]) {
    self.shown = shown
    self.more = more
  }
}

public enum TodayStories {
  public static func visible(
    _ items: [Item], lang: Lang, bilingual: Bool = false, length: ReaderSummaryLength = .short
  ) -> [TodayStory] {
    items.compactMap { item in
      guard let title = item.title(in: lang) else { return nil }
      let summary = StoryDetail.pickSummary(SummaryVersions(item, lang: lang), wanted: length)?.text
      let other = bilingual ? item.title(in: lang == .vi ? .en : .vi) : nil
      return TodayStory(
        item: item, title: title,
        summary: summary?.isEmpty == false ? summary : nil,
        secondTitle: other == title ? nil : other)
    }
  }

  public static func today(
    _ feed: Feed, lang: Lang, bilingual: Bool = false, length: ReaderSummaryLength = .short
  ) -> (date: String?, stories: [TodayStory]) {
    let day = feed.days.first
    return (day?.date ?? feed.tldr?.date, visible(day?.items ?? [], lang: lang, bilingual: bilingual, length: length))
  }

  /// The newest day's stories, then the ones the brief cites from earlier days: just after midnight the day
  /// holds a few stories while the brief still cites yesterday's. Every count and filter on Today reads this set.
  public static func scope(
    _ feed: Feed, lang: Lang, bilingual: Bool = false, length: ReaderSummaryLength = .short
  ) -> [TodayStory] {
    let day = today(feed, lang: lang, bilingual: bilingual, length: length).stories
    var seen = Set(day.map(\.id))
    var cited: [Item] = []
    for row in TodayDigest.unique(TodayDigest.rows(feed, lang: lang)) {
      guard let id = row.itemId, let item = feed.itemsById[id], seen.insert(id).inserted else { continue }
      cited.append(item)
    }
    return day + visible(cited, lang: lang, bilingual: bilingual, length: length)
  }

  public static func hasTag(_ item: Item, _ tag: String) -> Bool {
    let needle = tag.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !needle.isEmpty else { return false }
    return item.tags.contains { $0.lowercased() == needle }
      || item.title.lowercased().contains(needle)
      || (item.titleVi?.lowercased().contains(needle) ?? false)
  }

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

  public static func interestCounts(_ stories: [TodayStory]) -> [ReaderInterest: Int] {
    Dictionary(uniqueKeysWithValues: ReaderInterest.allCases.map { interest in
      (interest, stories.filter { interest.matches($0.item) }.count)
    })
  }

  public static func offeredInterests(_ counts: [ReaderInterest: Int], followed: Set<ReaderInterest>) -> InterestOffer {
    let all = ReaderInterest.allCases
    let busy = all.filter { (counts[$0] ?? 0) > 0 }
    guard !busy.isEmpty else { return InterestOffer(shown: all, more: []) }
    let quiet = all.filter { (counts[$0] ?? 0) == 0 }
    return InterestOffer(shown: busy + quiet.filter(followed.contains), more: quiet.filter { !followed.contains($0) })
  }

  public static func filter(
    _ stories: [TodayStory], interests: Set<ReaderInterest> = [], tag: String? = nil
  ) -> [TodayStory] {
    stories.filter { matches($0.item, interests: interests, tag: tag) }
  }

  public static func matches(_ item: Item, interests: Set<ReaderInterest>, tag: String?) -> Bool {
    if !interests.isEmpty, !Personalize.matches(item, interests) { return false }
    if let tag, !hasTag(item, tag) { return false }
    return true
  }
}

public enum StoryNeighbors {
  public static func adjacent(_ id: String, in ids: [String], step: Int) -> String? {
    guard step != 0, let index = ids.firstIndex(of: id) else { return nil }
    let next = index + step
    guard ids.indices.contains(next) else { return nil }
    return ids[next]
  }
}

public struct BriefLength: Identifiable, Equatable, Sendable {
  public let count: Int
  public let rows: Int
  public let isAll: Bool

  public var id: Int { count }

  public init(count: Int, rows: Int, isAll: Bool) {
    self.count = count
    self.rows = rows
    self.isAll = isAll
  }

  public static func choices(rows total: Int, steps: [Int] = TodayDigest.steps) -> [BriefLength] {
    guard let whole = steps.last else { return [] }
    let shorter = steps.dropLast().filter { $0 < total }
    guard !shorter.isEmpty else { return [] }
    return shorter.map { BriefLength(count: $0, rows: $0, isAll: false) }
      + [BriefLength(count: whole, rows: min(total, whole), isAll: true)]
  }

  public static func chosen(_ count: Int, in choices: [BriefLength]) -> BriefLength? {
    choices.first { !$0.isAll && $0.count == count } ?? choices.last
  }
}

public enum TodayDigest {
  public static let steps = [8, 12, 16]

  public static func next(after limit: Int) -> Int {
    steps.first { $0 > limit } ?? limit
  }
  public static func unique(_ rows: [DigestRow]) -> [DigestRow] {
    var seen = Set<String>()
    return rows.filter { row in
      guard let id = row.itemId, !id.isEmpty else { return true }
      return seen.insert(id).inserted
    }
  }

  public static func shown(_ feed: Feed, lang: Lang, tag: String?, limit: Int) -> [DigestRow] {
    Array(unique(rows(feed, lang: lang, tag: tag)).prefix(limit))
  }

  /// The card's short headline, else the story's own title. Nil leads with the brief's sentence.
  public static func title(_ row: DigestRow, item: Item?, lang: Lang) -> String? {
    row.card?.headline ?? item?.title(in: lang)
  }

  /// The row to set under its own headline: the card's summary when there is one. A bullet can be only the
  /// headline again: then the story's summary stands in, or nothing when there is none.
  public static func detail(_ row: DigestRow, item: Item?, lang: Lang) -> DigestRow? {
    if let card = row.card {
      var out = row
      out.text = card.summary
      return out
    }
    guard let item, let title = item.title(in: lang), sameWords(row.text, title) else {
      return row.text.isEmpty ? nil : row
    }
    guard let summary = StoryDetail.summary(item, lang: lang).first, !sameWords(summary, title) else { return nil }
    var out = row
    out.text = summary
    return out
  }

  private static func sameWords(_ a: String, _ b: String) -> Bool {
    func words(_ text: String) -> [Substring] {
      text.lowercased().split { !$0.isLetter && !$0.isNumber }
    }
    return words(a) == words(b)
  }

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
