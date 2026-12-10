import Foundation

/// What the immediate banners already told the reader, per language, and the
/// rule for each kind. The scheduler saves first and asks the switches after, so
/// turning a kind on later never replays a backlog. The first refresh after
/// install only remembers: it is silent.
public enum NotifyMemory {
  /// Trending ids kept per language.
  static let trendingCap = 200
  /// A trending post older than this is remembered, never announced: the first
  /// feed that carries trending posts holds two days of them.
  public static let trendingWindow: TimeInterval = 12 * 60 * 60
  /// The closed week is looked for at most this often, so a background refresh stays light.
  public static let weeklyInterval: TimeInterval = 6 * 60 * 60

  /// The newest edition date announced (or seen at install), yyyy-MM-dd.
  public static func editionKey(_ lang: Lang) -> String { "aidr.notify.edition.\(lang.rawValue)" }
  /// Trending ids already seen, newest first.
  public static func trendingKey(_ lang: Lang) -> String { "aidr.notify.trendingSeen.\(lang.rawValue)" }
  /// The newest closed week announced (or passed over), yyyy-Www.
  public static func weeklyKey(_ lang: Lang) -> String { "aidr.notify.week.\(lang.rawValue)" }
  /// Seconds since the epoch of the last /api/week request for a banner.
  public static func weeklyCheckedKey(_ lang: Lang) -> String { "aidr.notify.weekChecked.\(lang.rawValue)" }

  // MARK: Edition

  /// The edition to announce now, or nil. Remembers the date when `lang` has a
  /// digest; a VI digest still being written is not remembered, so it is
  /// announced once it lands. An edition older than yesterday is not news.
  public static func editionReady(
    feed: Feed, lang: Lang, now: Date, timeZone: TimeZone, defaults: UserDefaults
  ) -> NotifyContent? {
    guard let date = feed.tldr?.date, !date.isEmpty, let content = NotifyContent.edition(feed, lang: lang) else {
      return nil
    }
    let key = editionKey(lang)
    let last = defaults.string(forKey: key)
    if let last, date <= last { return nil }
    defaults.set(date, forKey: key)
    guard last != nil, NotifyContent.isCurrent(editionDate: date, fire: now, timeZone: timeZone) else { return nil }
    var ready = content
    ready.relevance = NotifyContent.Relevance.editionReady
    return ready
  }

  // MARK: Trending

  /// One banner for the newest trending post in `lang` not seen before, with
  /// "+ N more" for the rest, or nil. Every post in the feed is remembered.
  public static func trending(feed: Feed, lang: Lang, now: Date, defaults: UserDefaults) -> NotifyContent? {
    let posts = TrendingNow.posts(feed, lang: lang)
    let key = trendingKey(lang)
    let stored = defaults.stringArray(forKey: key)
    let known = Set(stored ?? [])
    let novel = posts.filter { !known.contains($0.id) }
    if stored == nil || !novel.isEmpty {
      var seen = Set<String>()
      let merged = (posts.map(\.id) + (stored ?? [])).filter { seen.insert($0).inserted }
      defaults.set(Array(merged.prefix(trendingCap)), forKey: key)
    }
    guard stored != nil else { return nil }
    let floor = now.timeIntervalSince1970 - trendingWindow
    let items = feed.itemsById
    let candidates = novel
      .filter { TimeInterval($0.postedAt) >= floor }
      .compactMap { items[$0.id] }
      .filter { $0.title(in: lang) != nil }
    guard let top = candidates.first else { return nil }
    return NotifyContent.trending(top, more: candidates.count - 1, lang: lang)
  }

  // MARK: Weekly

  /// The closed week to look for now, or nil. The first call only remembers
  /// the current closed week. A week already announced, or looked for less than
  /// `weeklyInterval` ago, is not asked for.
  public static func weeklyDue(lang: Lang, now: Date, defaults: UserDefaults) -> String? {
    guard let week = ArchiveCalendar.lastClosedWeek(today: ArchiveCalendar.today(now)),
      ArchiveCalendar.issue(week) != nil
    else { return nil }
    let key = weeklyKey(lang)
    guard let last = defaults.string(forKey: key) else {
      defaults.set(week, forKey: key)
      return nil
    }
    guard week > last else { return nil }
    let checked = defaults.double(forKey: weeklyCheckedKey(lang))
    guard now.timeIntervalSince1970 - checked >= weeklyInterval else { return nil }
    return week
  }

  public static func markWeekChecked(lang: Lang, now: Date, defaults: UserDefaults) {
    defaults.set(now.timeIntervalSince1970, forKey: weeklyCheckedKey(lang))
  }

  public static func markWeek(_ week: String, lang: Lang, defaults: UserDefaults) {
    defaults.set(week, forKey: weeklyKey(lang))
  }
}
