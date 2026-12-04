import AIDRKit
import Foundation
import Observation

extension ArchiveClient {
  /// The shared client: production, or the Debug fixture and offline hooks like Today (see ContentClient.live).
  static func live() -> ArchiveClient { ArchiveClient(content: .live) }
}

/// What a screen's load task is keyed on: a new page or a new language reloads.
struct ArchiveLoadKey: Hashable {
  var page: String
  var lang: Lang
}

/// Stories a day page shows a thumbnail or highlight tags for, read from disk
/// first and fetched by 8-character id. Their images are decoration, so a
/// failed fetch leaves a row without one. (A month's rows need none: the month
/// response carries each lead's picture and tags.)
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

  nonisolated private static func story(_ id: String, _ client: ArchiveClient) async -> Item? {
    if let cached = await client.cachedStory(id) { return cached }
    return await client.loadStory(id)
  }

  /// Loads the stories not held yet, six at a time: the disk first, then the
  /// network, both off the main actor.
  func ensure(_ ids: [String]) async {
    var wanted: [String] = []
    for id in ids where items[id] == nil && !inflight.contains(id) && !wanted.contains(id) { wanted.append(id) }
    if wanted.isEmpty { return }
    inflight.formUnion(wanted)
    defer { inflight.subtract(wanted) }
    let client = self.client
    await withTaskGroup(of: (String, Item?).self) { group in
      var next = 0
      while next < min(6, wanted.count) {
        let id = wanted[next]
        next += 1
        group.addTask { (id, await Self.story(id, client)) }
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
          group.addTask { (id, await Self.story(id, client)) }
        }
      }
    }
  }
}

/// One month of the calendar: a count, a lead headline, picture and tags per
/// day from /api/calendar, painted from disk and then refreshed in one request.
@MainActor
@Observable
final class ArchiveMonthModel {
  /// The language the headlines show. The stored months are language-neutral
  /// (the server sends title and title_vi), so a language change re-derives
  /// `summaries` from them with no network.
  private(set) var lang: Lang
  let client: ArchiveClient
  private var months: [String: ArchiveMonth] = [:]
  private var metas: [String: ContentMeta] = [:]
  private(set) var today: String
  private(set) var month: String
  private(set) var summaries: [String: ArchiveDaySummary] = [:]
  /// Requests still on their way.
  private(set) var pending = 0
  /// 1 when the last refresh of the month failed.
  private(set) var failedCount = 0
  private(set) var lastError: String?
  /// When the month was last confirmed current by the server.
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

  /// Shows `target` when it is inside the archive (the week strip follows the
  /// selected day into another month).
  func show(month target: String) {
    guard target >= ArchiveCalendar.firstMonth, target <= currentMonth else { return }
    month = target
  }

  /// Paints the days of a month other than the one shown, for a strip week
  /// that crosses a month edge. The shown month's status does not change.
  func prefetch(month target: String) async {
    guard target != month, target >= ArchiveCalendar.firstMonth, target <= currentMonth else { return }
    if months[target] == nil, let cached = await client.cachedMonth(target) { apply(cached) }
    if let meta = metas[target], ContentKey.month(target).freshness(meta, now: Date()) != .stale { return }
    if let fresh = try? await client.fetchMonth(target) { apply(fresh) }
  }

  /// `force` is pull to refresh. Otherwise a month the cache says is fresh
  /// (the current month for five minutes) or final (a past month fetched after
  /// it settled) makes no request.
  func load(lang: Lang, force: Bool = false) async {
    if lang != self.lang {
      self.lang = lang
      rebuild()
    }
    today = ArchiveCalendar.today()
    let target = month
    if months[target] == nil, let cached = await client.cachedMonth(target) {
      guard target == month else { return }
      apply(cached)
    }
    updatedAt = metas[target]?.validatedAt
    failedCount = 0
    allFailed = false
    lastError = nil
    if !force, let meta = metas[target], ContentKey.month(target).freshness(meta, now: Date()) != .stale { return }
    pending = 1
    do {
      let fresh = try await client.fetchMonth(target)
      if target == month {
        apply(fresh)
        updatedAt = fresh.meta.validatedAt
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

  private func apply(_ stamped: Stamped<ArchiveMonth>) {
    let edition = stamped.value
    months[edition.month] = edition
    metas[edition.month] = stamped.meta
    for summary in edition.summaries(lang: lang) { summaries[summary.date] = summary }
  }

  private func rebuild() {
    summaries = [:]
    for edition in months.values {
      for summary in edition.summaries(lang: lang) { summaries[summary.date] = summary }
    }
  }

  /// A thumbnail for a day's lead, from the picture the month response named.
  func thumb(_ summary: ArchiveDaySummary) -> URL? {
    summary.leadId.flatMap { client.thumbURL(itemId: $0, image: summary.leadImageUrl) }
  }
}

/// The selected day under the calendar: its highlights (ArchiveHighlights),
/// read from the day twin, disk first, with their pictures fetched by id.
@MainActor
@Observable
final class ArchiveDayPreview {
  enum Phase { case idle, loading, loaded, empty, failed }

  let stories: ArchiveStories
  private let client: ArchiveClient
  private(set) var date: String?
  private(set) var lang: Lang?
  private(set) var day: ArchiveDay?
  private(set) var phase: Phase = .idle

  init(client: ArchiveClient = .live()) {
    self.client = client
    self.stories = ArchiveStories(client: client)
  }

  var highlights: [ArchiveHighlight] { day.map { ArchiveHighlights.pick($0) } ?? [] }

  func load(date: String, lang: Lang) async {
    if date != self.date || lang != self.lang {
      self.date = date
      self.lang = lang
      day = nil
      phase = .loading
    }
    if day == nil, let cached = await client.cachedDay(date, lang: lang) {
      guard date == self.date, lang == self.lang else { return }
      day = cached.value
      phase = .loaded
      if ContentKey.day(date, lang).freshness(cached.meta, now: Date()) == .final {
        await prefetch()
        return
      }
    }
    do {
      let fresh = try await client.fetchDay(date, lang: lang)
      guard date == self.date, lang == self.lang else { return }
      if let fresh {
        day = fresh.value
        phase = .loaded
      } else if day == nil {
        phase = .empty
      }
    } catch {
      guard date == self.date, lang == self.lang else { return }
      if day == nil { phase = .failed }
    }
    await prefetch()
  }

  private func prefetch() async {
    await stories.ensure(highlights.compactMap(\.storyId))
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
    if let cached = await client.cachedDay(target, lang: lang) {
      guard target == date, lang == self.lang else { return }
      day = cached.value
      phase = .loaded
      updatedAt = cached.meta.validatedAt
      // Final by when this copy was fetched, not by what today is.
      if ContentKey.day(target, lang).freshness(cached.meta, now: Date()) == .final {
        await prefetch()
        return
      }
    }
    do {
      let fresh = try await client.fetchDay(target, lang: lang)
      guard target == date, lang == self.lang else { return }
      day = fresh?.value
      phase = fresh == nil ? .empty : .loaded
      refreshFailed = false
      updatedAt = fresh?.meta.validatedAt
    } catch {
      guard target == date, lang == self.lang else { return }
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

  func load() async {
    let target = week
    today = ArchiveCalendar.today()
    if let cached = await client.cachedWeek(target) {
      guard target == week else { return }
      edition = cached.value
      phase = .loaded
      updatedAt = cached.value.updatedDate ?? cached.meta.validatedAt
      if ContentKey.week(target).freshness(cached.meta, now: Date()) == .final { return }
    }
    do {
      let fresh = try await client.fetchWeek(target)
      guard target == week else { return }
      edition = fresh?.value
      phase = fresh == nil ? .missing : .loaded
      refreshFailed = false
      updatedAt = fresh.map { $0.value.updatedDate ?? $0.meta.validatedAt }
    } catch {
      guard target == week else { return }
      refreshFailed = true
      if edition == nil { phase = .failed }
    }
  }
}

/// The weekly editions list, newest first. Each row's edition loads when the
/// row appears (disk first, off the main actor); a week the cache says is
/// final never asks the server again.
@MainActor
@Observable
final class ArchiveWeeksModel {
  private let client: ArchiveClient
  private(set) var today: String
  private(set) var weeks: [String]
  private(set) var editions: [String: ArchiveWeekEdition] = [:]
  private var metas: [String: ContentMeta] = [:]
  /// The last refresh failed; rows keep their saved editions.
  private(set) var refreshFailed = false

  init(client: ArchiveClient = .live()) {
    self.client = client
    let today = ArchiveCalendar.today()
    self.today = today
    self.weeks = ArchiveCalendar.weeks(today: today)
  }

  /// The newest edition write among the rows.
  var updatedAt: Date? { editions.values.compactMap(\.updatedDate).max() }

  private func isFinal(_ week: String) -> Bool {
    guard let meta = metas[week] else { return false }
    return ContentKey.week(week).freshness(meta, now: Date()) == .final
  }

  func ensure(_ week: String) async {
    if editions[week] == nil, let cached = await client.cachedWeek(week) {
      editions[week] = cached.value
      metas[week] = cached.meta
    }
    if isFinal(week) { return }
    do {
      if let fresh = try await client.fetchWeek(week) {
        editions[week] = fresh.value
        metas[week] = fresh.meta
      }
    } catch {
      refreshFailed = true
    }
  }

  /// Pull to refresh: the weeks that can still change.
  func refresh() async {
    today = ArchiveCalendar.today()
    weeks = ArchiveCalendar.weeks(today: today)
    refreshFailed = false
    for week in weeks { await ensure(week) }
  }
}
