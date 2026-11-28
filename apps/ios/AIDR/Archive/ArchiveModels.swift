import AIDRKit
import Foundation
import Observation

/// What a screen's load task is keyed on: a new page or a new language reloads.
struct ArchiveLoadKey: Hashable {
  var page: String
  var lang: Lang
}

extension ArchiveClient {
  /// AIDR_API_BASE points the app at another origin, like TodayStore does.
  static func live() -> ArchiveClient {
    if let raw = ProcessInfo.processInfo.environment["AIDR_API_BASE"], let base = URL(string: raw) {
      return ArchiveClient(api: APIClient(base: base))
    }
    return ArchiveClient()
  }
}

/// Stories the archive rows show a thumbnail or highlight tags for, read from
/// disk first and fetched by 8-character id. Their images are decoration, so a
/// failed fetch leaves a row without one.
@MainActor
@Observable
final class ArchiveStories {
  private(set) var items: [String: Item] = [:]
  let client: ArchiveClient
  private var inflight: Set<String> = []

  init(client: ArchiveClient = .live()) {
    self.client = client
  }

  func item(_ id: String?) -> Item? {
    guard let id else { return nil }
    return items[id]
  }

  func thumb(_ id: String?) -> URL? {
    guard let item = item(id) else { return nil }
    return client.thumbURL(for: item)
  }

  /// Loads the stories not held yet, six at a time.
  func ensure(_ ids: [String]) async {
    var wanted: [String] = []
    for id in ids where items[id] == nil && !inflight.contains(id) && !wanted.contains(id) {
      if let cached = client.cachedStory(id) {
        items[id] = cached
      } else {
        wanted.append(id)
      }
    }
    if wanted.isEmpty { return }
    inflight.formUnion(wanted)
    defer { inflight.subtract(wanted) }
    let client = self.client
    await withTaskGroup(of: (String, Item?).self) { group in
      var next = 0
      while next < min(6, wanted.count) {
        let id = wanted[next]
        next += 1
        group.addTask {
          let item = await client.loadStory(id)
          return (id, item)
        }
      }
      for await result in group {
        if let item = result.1 { items[result.0] = item }
        if Task.isCancelled {
          group.cancelAll()
          continue
        }
        if next < wanted.count {
          let id = wanted[next]
          next += 1
          group.addTask {
            let item = await client.loadStory(id)
            return (id, item)
          }
        }
      }
    }
  }
}

/// One month of the calendar: a count and a lead headline per day from
/// /api/calendar, painted from disk and then refreshed in one request.
@MainActor
@Observable
final class ArchiveMonthModel {
  /// The language the headlines show. The stored months are language-neutral
  /// (the server sends title and title_vi), so a language change re-derives
  /// `summaries` from them with no network.
  private(set) var lang: Lang
  let client: ArchiveClient
  private var months: [String: ArchiveMonth] = [:]
  private(set) var today: String
  private(set) var month: String
  private(set) var summaries: [String: ArchiveDaySummary] = [:]
  /// Requests still on their way.
  private(set) var pending = 0
  /// 1 when the last refresh of the month failed.
  private(set) var failedCount = 0
  private(set) var lastError: String?
  /// When the month was last fetched.
  private(set) var updatedAt: Date?

  init(lang: Lang, client: ArchiveClient = .live(), now: Date = Date()) {
    self.lang = lang
    self.client = client
    let today = ArchiveCalendar.today(now)
    self.today = today
    self.month = ArchiveCalendar.month(of: today)
  }

  var currentMonth: String { ArchiveCalendar.month(of: today) }
  var isCurrentMonth: Bool { month == currentMonth }
  var hasPrevious: Bool { month > ArchiveCalendar.firstMonth }
  var hasNext: Bool { month < currentMonth }
  var isLoading: Bool { pending > 0 }
  var failed: Bool { failedCount > 0 }
  /// The refresh failed while the screen shows saved days.
  var isOffline: Bool { failedCount > 0 && allFailed && !summaries.isEmpty }
  private var allFailed = false
  var monthDates: [String] { ArchiveCalendar.monthDates(month) }
  var maxCount: Int { monthDates.compactMap { summaries[$0]?.count }.max() ?? 0 }
  /// The month's days, newest first.
  var agenda: [ArchiveDaySummary] { monthDates.reversed().compactMap { summaries[$0] } }

  func step(_ delta: Int) {
    guard let next = ArchiveCalendar.shiftMonth(month, delta), next >= ArchiveCalendar.firstMonth,
      next <= currentMonth
    else { return }
    month = next
  }

  func goToday() { month = currentMonth }

  func load(lang: Lang) async {
    if lang != self.lang {
      self.lang = lang
      rebuild()
    }
    today = ArchiveCalendar.today()
    let target = month
    if let cached = client.cachedMonth(target) { apply(cached) }
    updatedAt = client.monthFetchedAt(target)
    failedCount = 0
    allFailed = false
    lastError = nil
    // One request per month (/api/calendar). The edge caches past months for
    // a day, so always asking keeps a month fetched mid-month correct later.
    pending = 1
    do {
      let fresh = try await client.fetchMonth(target)
      if target == month {
        apply(fresh)
        updatedAt = client.monthFetchedAt(target)
      }
    } catch {
      if target == month {
        failedCount = 1
        allFailed = true
        lastError = error.localizedDescription
      }
    }
    if target == month { pending = 0 }
  }

  private func apply(_ edition: ArchiveMonth) {
    months[edition.month] = edition
    for summary in edition.summaries(lang: lang) { summaries[summary.date] = summary }
  }

  private func rebuild() {
    summaries = [:]
    for edition in months.values {
      for summary in edition.summaries(lang: lang) { summaries[summary.date] = summary }
    }
  }
}

/// One day page: the digest and the ranked stories of `date`, with in-place
/// previous and next so Back still returns to where the reader came from.
@MainActor
@Observable
final class ArchiveDayModel {
  enum Phase { case loading, loaded, empty, failed }

  /// The day twin is one file per language, so a language change reloads the day.
  private(set) var lang: Lang
  let stories: ArchiveStories
  private let client: ArchiveClient
  private(set) var today: String
  private(set) var date: String
  private(set) var day: ArchiveDay?
  private(set) var phase: Phase = .loading
  private(set) var updatedAt: Date?
  /// The last refresh failed; the screen keeps what it has.
  private(set) var refreshFailed = false

  init(date: String, lang: Lang, client: ArchiveClient = .live()) {
    self.date = date
    self.lang = lang
    self.client = client
    self.today = ArchiveCalendar.today()
    self.stories = ArchiveStories(client: client)
  }

  var canGoPrevious: Bool {
    guard let previous = ArchiveCalendar.addDays(date, -1) else { return false }
    return previous >= ArchiveCalendar.firstDate
  }

  var canGoNext: Bool { date < today }

  func step(_ delta: Int) {
    guard let next = ArchiveCalendar.addDays(date, delta), ArchiveCalendar.isArchiveDate(next, today: today)
    else { return }
    date = next
    day = nil
    phase = .loading
    updatedAt = nil
    refreshFailed = false
  }

  func load(lang: Lang) async {
    if lang != self.lang {
      self.lang = lang
      day = nil
      phase = .loading
      updatedAt = nil
      refreshFailed = false
    }
    let target = date
    today = ArchiveCalendar.today()
    if let cached = client.cachedDay(target, lang: lang) {
      day = cached
      phase = .loaded
      updatedAt = client.dayFetchedAt(target, lang: lang)
    }
    if day != nil && ArchiveCalendar.isFinalDay(target, fetchedAt: updatedAt) {
      await prefetch()
      return
    }
    do {
      let fresh = try await client.fetchDay(target, lang: lang)
      guard target == date else { return }
      day = fresh
      phase = fresh == nil ? .empty : .loaded
      refreshFailed = false
      updatedAt = client.dayFetchedAt(target, lang: lang)
    } catch {
      guard target == date else { return }
      refreshFailed = true
      if day == nil { phase = .failed }
    }
    await prefetch()
  }

  private func prefetch() async {
    guard let day else { return }
    await stories.ensure(day.digest.compactMap(\.storyId) + day.stories.prefix(3).map(\.storyId))
  }
}

/// One weekly edition, with in-place previous and next issue.
@MainActor
@Observable
final class ArchiveWeekModel {
  enum Phase { case loading, loaded, missing, failed }

  private let client: ArchiveClient
  private(set) var today: String
  private(set) var week: String
  private(set) var edition: ArchiveWeekEdition?
  private(set) var phase: Phase = .loading
  private(set) var updatedAt: Date?
  private(set) var refreshFailed = false

  init(week: String, client: ArchiveClient = .live()) {
    self.week = week
    self.client = client
    self.today = ArchiveCalendar.today()
  }

  var issue: Int? { ArchiveCalendar.issue(week) }

  var canGoPrevious: Bool {
    guard let previous = ArchiveCalendar.shiftWeek(week, -1) else { return false }
    return ArchiveCalendar.issue(previous) != nil
  }

  var canGoNext: Bool {
    guard let next = ArchiveCalendar.shiftWeek(week, 1) else { return false }
    return ArchiveCalendar.isLinkedWeek(next, today: today)
  }

  func step(_ delta: Int) {
    guard let next = ArchiveCalendar.shiftWeek(week, delta),
      ArchiveCalendar.isLinkedWeek(next, today: today)
    else { return }
    week = next
    edition = nil
    phase = .loading
    updatedAt = nil
    refreshFailed = false
  }

  func thumb(_ story: ArchiveWeekStory) -> URL? {
    client.thumbURL(itemId: story.itemId, image: story.imageUrl)
  }

  func load() async {
    let target = week
    today = ArchiveCalendar.today()
    if let cached = client.cachedWeek(target) {
      edition = cached
      phase = .loaded
      updatedAt = cached.updatedDate ?? client.weekFetchedAt(target)
      if ArchiveCalendar.isFinalWeek(target, fetchedAt: client.weekFetchedAt(target), provisional: cached.isProvisional) {
        return
      }
    }
    do {
      let fresh = try await client.fetchWeek(target)
      guard target == week else { return }
      edition = fresh
      phase = fresh == nil ? .missing : .loaded
      refreshFailed = false
      updatedAt = fresh?.updatedDate ?? client.weekFetchedAt(target)
    } catch {
      guard target == week else { return }
      refreshFailed = true
      if edition == nil { phase = .failed }
    }
  }
}

/// The weekly editions list, newest first. Each row's edition loads when the
/// row appears; a closed week older than the last one never refetches.
@MainActor
@Observable
final class ArchiveWeeksModel {
  private let client: ArchiveClient
  private(set) var today: String
  private(set) var weeks: [String]
  private(set) var editions: [String: ArchiveWeekEdition] = [:]
  /// The last refresh failed; rows keep their saved editions.
  private(set) var refreshFailed = false

  init(client: ArchiveClient = .live()) {
    self.client = client
    let today = ArchiveCalendar.today()
    self.today = today
    self.weeks = ArchiveCalendar.weeks(today: today)
    for week in weeks {
      if let cached = client.cachedWeek(week) { editions[week] = cached }
    }
  }

  /// The newest edition write among the rows.
  var updatedAt: Date? { editions.values.compactMap(\.updatedDate).max() }

  func thumb(_ story: ArchiveWeekStory) -> URL? {
    client.thumbURL(itemId: story.itemId, image: story.imageUrl)
  }

  private func isFinal(_ week: String) -> Bool {
    guard let edition = editions[week] else { return false }
    return ArchiveCalendar.isFinalWeek(week, fetchedAt: client.weekFetchedAt(week), provisional: edition.isProvisional)
  }

  func ensure(_ week: String) async {
    if isFinal(week) { return }
    do {
      if let fresh = try await client.fetchWeek(week) { editions[week] = fresh }
    } catch {
      refreshFailed = true
    }
  }

  /// Pull to refresh: the weeks that can still change.
  func refresh() async {
    today = ArchiveCalendar.today()
    weeks = ArchiveCalendar.weeks(today: today)
    refreshFailed = false
    for week in weeks where !isFinal(week) {
      await ensure(week)
    }
  }
}
