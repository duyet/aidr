import AIDRKit
import Foundation
import Observation

extension ArchiveClient {
  static func live() -> ArchiveClient { ArchiveClient(content: .live) }
}

struct ArchiveLoadKey: Hashable {
  var page: String
  var lang: Lang
}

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

@MainActor
@Observable
final class ArchiveMonthModel {
  private(set) var lang: Lang
  let client: ArchiveClient
  private var months: [String: ArchiveMonth] = [:]
  private var metas: [String: ContentMeta] = [:]
  private(set) var today: String
  private(set) var month: String
  private(set) var summaries: [String: ArchiveDaySummary] = [:]
  private var pending: [String: Int] = [:]
  private(set) var failedCount = 0
  private(set) var lastError: String?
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
  var isLoading: Bool { (pending[month] ?? 0) > 0 }
  var failed: Bool { failedCount > 0 }
  var isOffline: Bool { failedCount > 0 && allFailed && !summaries.isEmpty }
  private var allFailed = false
  var monthDates: [String] { ArchiveCalendar.monthDates(month) }
  var maxCount: Int { monthDates.compactMap { summaries[$0]?.count }.max() ?? 0 }
  var agenda: [ArchiveDaySummary] { monthDates.reversed().compactMap { summaries[$0] } }

  func step(_ delta: Int) {
    guard let next = ArchiveCalendar.shiftMonth(month, delta), next >= ArchiveCalendar.firstMonth,
      next <= currentMonth
    else { return }
    month = next
  }

  func goToday() { month = currentMonth }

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
    pending[target, default: 0] += 1
    defer {
      if let count = pending[target], count > 1 { pending[target] = count - 1 } else { pending[target] = nil }
    }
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

  func thumb(_ summary: ArchiveDaySummary) -> URL? {
    summary.leadId.flatMap { client.thumbURL(itemId: $0, image: summary.leadImageUrl) }
  }
}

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

@MainActor
@Observable
final class ArchiveDayModel {
  enum Phase { case loading, loaded, empty, failed }

  private(set) var lang: Lang
  let stories: ArchiveStories
  private let client: ArchiveClient
  private(set) var today: String
  private(set) var date: String
  private(set) var day: ArchiveDay?
  private(set) var phase: Phase = .loading
  private(set) var updatedAt: Date?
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
      if ContentKey.day(target, lang).freshness(cached.meta, now: Date()) == .final {
        await prefetch()
        return
      }
    }
    do {
      let fresh = try await client.fetchDay(target, lang: lang)
      guard target == date, lang == self.lang else { return }
      refreshFailed = false
      if let fresh {
        day = fresh.value
        phase = .loaded
        updatedAt = fresh.meta.validatedAt
      } else if day == nil {
        // A 404 can be the server between two states; a day this device already showed does not stop existing.
        phase = .empty
      }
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
  private let now: () -> Date

  init(week: String, client: ArchiveClient = .live(), now: @escaping () -> Date = Date.init) {
    self.week = week
    self.client = client
    self.now = now
    self.today = ArchiveCalendar.today(now())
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
    today = ArchiveCalendar.today(now())
    if let cached = await client.cachedWeek(target) {
      guard target == week else { return }
      edition = cached.value
      phase = .loaded
      updatedAt = cached.value.updatedDate ?? cached.meta.validatedAt
      if ContentKey.week(target).freshness(cached.meta, now: now()) == .final { return }
    }
    do {
      let fresh = try await client.fetchWeek(target)
      guard target == week else { return }
      refreshFailed = false
      if let fresh {
        edition = fresh.value
        phase = .loaded
        updatedAt = fresh.value.updatedDate ?? fresh.meta.validatedAt
      } else if edition == nil {
        // A 404 is also what the server answers in the gap between a week closing (Monday 00:00 in Vietnam)
        // and its snapshot landing. An edition this device already read does not stop existing.
        phase = .missing
      }
    } catch {
      guard target == week else { return }
      refreshFailed = true
      if edition == nil { phase = .failed }
    }
  }
}

@MainActor
@Observable
final class ArchiveWeeksModel {
  private let client: ArchiveClient
  private let now: () -> Date
  private(set) var today: String
  private var calendarWeeks: [String]
  private(set) var editions: [String: ArchiveWeekEdition] = [:]
  private var metas: [String: ContentMeta] = [:]
  private var missing: Set<String> = []
  private(set) var refreshFailed = false

  init(client: ArchiveClient = .live(), now: @escaping () -> Date = Date.init) {
    self.client = client
    self.now = now
    let today = ArchiveCalendar.today(now())
    self.today = today
    self.calendarWeeks = ArchiveCalendar.weeks(today: today)
  }

  /// The calendar's weeks, from the newest one the server has an edition for. The open week has none for the first
  /// hours after Monday 00:00 in Vietnam, and the week that just closed has none until its snapshot lands.
  var weeks: [String] {
    Array(calendarWeeks.drop(while: { missing.contains($0) }))
  }

  var updatedAt: Date? { editions.values.compactMap(\.updatedDate).max() }

  private func isFinal(_ week: String) -> Bool {
    guard let meta = metas[week] else { return false }
    return ContentKey.week(week).freshness(meta, now: now()) == .final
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
        missing.remove(week)
      } else if editions[week] == nil {
        missing.insert(week)
      }
    } catch {
      refreshFailed = true
    }
  }

  func refresh() async {
    today = ArchiveCalendar.today(now())
    calendarWeeks = ArchiveCalendar.weeks(today: today)
    refreshFailed = false
    for week in calendarWeeks { await ensure(week) }
  }
}
