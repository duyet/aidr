import Foundation

/// How a notification interrupts. Never Time Sensitive (DESIGN.md §5).
public enum NotifyLevel: String, Sendable {
  case active, passive
}

/// What one notification says. Pure: the scheduler turns it into a request.
public struct NotifyContent: Equatable, Sendable {
  public var title: String
  public var subtitle: String?
  public var body: String
  public var threadID: String
  /// The story a tap opens.
  public var storyID: String?
  /// Tried in order for the banner thumbnail.
  public var imageURLs: [URL]
  /// 0 to 1: how iOS orders this kind in a stack and which one a Scheduled
  /// Summary features. The daily brief is the highest.
  public var relevance: Double = 1.0
  /// Active lights the screen; passive arrives quietly. No kind is Time
  /// Sensitive, so Focus and Scheduled Summary hold every one (DESIGN.md §5).
  public var level: NotifyLevel = .active

  /// The relevance of each kind (DESIGN.md §5, Notifications).
  public enum Relevance {
    public static let dailyBrief = 1.0
    public static let editionReady = 0.8
    public static let trending = 0.7
    public static let weekly = 0.4
  }

  /// Rows the Today digest shows; "+ N tin nữa" counts the rest of them.
  static let digestShown = 8

  /// The edition's top digest bullet in `lang`. Nil when that language has no digest:
  /// VI never falls back to the EN bullets.
  public static func edition(_ feed: Feed, lang: Lang) -> NotifyContent? {
    guard let tldr = feed.tldr, let top = Digest.bullets(tldr, lang: lang).first else { return nil }
    let bullets = Digest.bullets(tldr, lang: lang)
    let more = max(min(bullets.count, digestShown) - 1, 0)
    let primary = top.itemIds.first.flatMap { feed.itemsById[$0] }
    var seen = Set<URL>()
    let images = [top.imageUrl, primary?.imageUrl].compactMap { $0.flatMap(URL.init(string:)) }
      .filter { seen.insert($0).inserted }
    let label = EditionDate.parse(tldr.date).map { dayLabel($0, lang: lang, timeZone: .gmt) } ?? tldr.date
    return NotifyContent(
      title: "AI;DR · \(label)",
      subtitle: more == 0 ? nil : (lang == .vi ? "+ \(more) tin nữa" : "+ \(more) more \(more == 1 ? "story" : "stories")"),
      body: plainText(top.text),
      threadID: "aidr.edition.\(tldr.date)",
      storyID: top.itemIds.first,
      imageURLs: images)
  }

  /// A story the Telegram channel posted as trending, as its post reads:
  /// "Trending" over the headline and the summary. `more` counts the other
  /// new trending stories of the same refresh. Nil when the story has no title in `lang`.
  public static func trending(_ item: Item, more: Int, lang: Lang) -> NotifyContent? {
    guard let headline = item.title(in: lang) else { return nil }
    let summary = plainText(lang == .vi ? (item.summaryVi ?? "") : (item.summary ?? ""))
    // "Trending" is the same word in Vietnamese. No emoji in a title (DESIGN.md §5).
    var title = "Trending"
    if more > 0 { title += lang == .vi ? " · + \(more) tin nữa" : " · + \(more) more" }
    return NotifyContent(
      title: title,
      subtitle: summary.isEmpty ? nil : headline,
      body: summary.isEmpty ? headline : summary,
      threadID: "aidr.trending",
      storyID: item.id,
      imageURLs: [item.imageUrl].compactMap { $0.flatMap(URL.init(string:)) },
      relevance: Relevance.trending)
  }

  /// A closed week's edition: "AI;DR Weekly · No. 8", "Weekly edition ready", and
  /// its lead story, which a tap opens. Nil when the week has no story in `lang`.
  public static func weekly(_ edition: ArchiveWeekEdition, lang: Lang) -> NotifyContent? {
    guard let lead = edition.lead(in: lang), let headline = lead.title(in: lang) else { return nil }
    let issue = ArchiveCalendar.issue(edition.week).map { ArchiveCalendar.issueLabel($0, lang: lang) }
    let range = ArchiveCalendar.weekRange(edition.week, lang: lang)
    let ready = lang == .vi ? "Bản tin tuần đã sẵn sàng" : "Weekly edition ready"
    return NotifyContent(
      title: [lang == .vi ? "AI;DR Tuần" : "AI;DR Weekly", issue].compactMap { $0 }.joined(separator: " · "),
      subtitle: [ready, range].compactMap { $0 }.joined(separator: " · "),
      body: plainText(headline),
      threadID: "aidr.weekly",
      storyID: lead.itemId,
      imageURLs: [lead.imageUrl].compactMap { $0.flatMap(URL.init(string:)) },
      relevance: Relevance.weekly, level: .passive)
  }

  /// True when an edition dated `editionDate` may head the notification that
  /// fires at `fire`: the fire day's edition or the day before's, which the
  /// title labels with its own date. Older than that and a reader who never
  /// opens the app would be told old news, so the generic request goes out.
  public static func isCurrent(editionDate: String, fire: Date, timeZone: TimeZone) -> Bool {
    let day = DateFormatter()
    day.timeZone = timeZone
    day.dateFormat = "yyyy-MM-dd"
    day.locale = Locale(identifier: "en_US_POSIX")
    guard let floor = ArchiveCalendar.addDays(day.string(from: fire), -1) else { return false }
    return editionDate >= floor
  }

  /// A fallback for a day the app has no edition for yet. It claims no news.
  public static func generic(for date: Date, lang: Lang, timeZone: TimeZone) -> NotifyContent {
    let day = DateFormatter()
    day.timeZone = timeZone
    day.dateFormat = "yyyy-MM-dd"
    day.locale = Locale(identifier: "en_US_POSIX")
    return NotifyContent(
      title: "AI;DR · \(dayLabel(date, lang: lang, timeZone: timeZone))",
      subtitle: nil,
      body: lang == .vi ? "Bản tin AI;DR hôm nay đã sẵn sàng." : "Today's AI;DR is ready.",
      threadID: "aidr.edition.\(day.string(from: date))",
      storyID: nil,
      imageURLs: [])
  }

  /// "Thứ Bảy 28/11" or "Saturday, Nov 28".
  static func dayLabel(_ date: Date, lang: Lang, timeZone: TimeZone) -> String {
    let formatter = DateFormatter()
    formatter.locale = lang.locale
    formatter.timeZone = timeZone
    formatter.dateFormat = lang == .vi ? "EEEE d/M" : "EEEE, MMM d"
    return formatter.string(from: date).capitalized(with: lang.locale)
  }

  /// A notification body is plain text: drop links, tags and emphasis marks.
  public static func plainText(_ text: String) -> String {
    var out = text
    let rules: [(String, String)] = [
      (#"<[^>]+>"#, ""),
      (#"!?\[([^\]]*)\]\([^)]*\)"#, "$1"),
      (#"(\*\*|__)(.+?)\1"#, "$2"),
      (#"`+([^`]*)`+"#, "$1"),
      (#"\s+"#, " "),
    ]
    for (pattern, template) in rules {
      out = out.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
    }
    return out.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// The story id a tapped notification carries.
  public static func storyID(from userInfo: [AnyHashable: Any]) -> String? {
    userInfo[userInfoStoryKey] as? String
  }

  static let userInfoStoryKey = "storyId"
}
