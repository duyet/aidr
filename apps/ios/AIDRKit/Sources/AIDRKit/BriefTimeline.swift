import Foundation
import Observation

/// The days after today's brief, loaded one at a time as the reader goes.
///
/// The walk goes back from the day after `anchor`: yesterday, the day before,
/// down to the first edition. A day is read from the phone first, so one the
/// reader has seen opens at once and offline. A day with no edition or no
/// digest in the reader's language is skipped. Nothing here blocks the UI: the
/// source reads and parses off the main actor.
@MainActor
@Observable
public final class BriefTimeline {
  /// Older days, newest first.
  public private(set) var sections: [BriefDaySection] = []
  public private(set) var tail: BriefTail = .loading

  /// Days kept ready beyond the one the reader is on.
  static let lookahead = 1
  private let lang: Lang
  private let source: BriefDaySource
  private let firstDate: String
  private let limit: Int
  private let withImages: Bool
  /// The wait before the one automatic retry of a failed day read.
  private let retryDelay: Duration

  private var anchor: String?
  /// The oldest day already tried.
  private var cursor: String?
  /// Bumped by start, so a walk that began for an earlier day stops quietly.
  private var generation = 0
  private var walking = false
  private var items: [String: [String: Item]] = [:]
  private var data: [String: BriefDayData] = [:]
  private var enriching: Set<String> = []

  public init(
    lang: Lang, source: BriefDaySource, firstDate: String = ArchiveCalendar.firstDate, limit: Int = 8,
    withImages: Bool = true, retryDelay: Duration = .seconds(1)
  ) {
    self.lang = lang
    self.source = source
    self.firstDate = firstDate
    self.limit = limit
    self.withImages = withImages
    self.retryDelay = retryDelay
  }

  /// Starts the walk below `date`, the day of today's brief. The same day
  /// again changes nothing; a new day starts over.
  public func start(after date: String) {
    guard anchor != date else { return }
    generation += 1
    walking = false
    anchor = date
    cursor = date
    sections = []
    data = [:]
    items = [:]
    enriching = []
    tail = .loading
    advance()
  }

  /// The reader settled on a page of `date`. Keeps older days ready and loads
  /// the stories of the day the reader is on.
  public func arrived(on date: String) {
    if sections.filter({ $0.date < date }).count < Self.lookahead, tail == .loading { advance() }
    enrich(date)
  }

  public func retry() {
    guard tail == .failed else { return }
    tail = .loading
    advance()
  }

  private func advance() {
    guard !walking, tail == .loading, anchor != nil else { return }
    walking = true
    let current = generation
    Task { [weak self] in await self?.walk(current) }
  }

  /// Steps back one day at a time until one has something to show, the archive
  /// ends or a read fails.
  private func walk(_ current: Int) async {
    defer { if current == generation { walking = false } }
    var probe = cursor ?? anchor ?? ""
    while current == generation {
      guard let next = ArchiveCalendar.addDays(probe, -1), next >= firstDate else {
        cursor = probe
        tail = .start
        return
      }
      let cached = await source.cached(next)
      var found = cached
      if found == nil {
        do {
          found = try await fetchRetryingOnce(next)
        } catch {
          if current == generation { tail = .failed }
          return
        }
      }
      guard current == generation else { return }
      probe = next
      cursor = next
      if let found, await append(found, generation: current) {
        // A saved day is asked about again in the background; the source
        // skips the network for a day that has settled.
        if cached != nil { refresh(next) }
        return
      }
    }
  }

  /// One failed read is often a blip (a dropped connection, a 5xx), so ask
  /// once more after a short wait before the reader sees an error.
  private func fetchRetryingOnce(_ date: String) async throws -> BriefDayData? {
    do {
      return try await source.fetch(date)
    } catch {
      try await Task.sleep(for: retryDelay)
      return try await source.fetch(date)
    }
  }

  /// Adds the day when it has a digest in the reader's language.
  private func append(_ day: BriefDayData, generation current: Int) async -> Bool {
    let ids = day.day.digest.prefix(limit).compactMap(\.storyId)
    let known = await source.cachedItems(Array(ids))
    guard current == generation, let section = BriefDayBuilder.section(day, items: known, lang: lang, limit: limit, withImages: withImages)
    else { return false }
    data[section.date] = day
    items[section.date] = known
    sections.append(section)
    sections.sort { $0.date > $1.date }
    // Its first stories are previewed on the day page with their pictures, so
    // they load now, not when the reader gets there.
    enrich(section.date)
    return true
  }

  /// Replaces a day with a fresh answer from the network when it differs.
  private func refresh(_ date: String) {
    Task { [weak self, source] in
      guard let fresh = try? await source.fetch(date) else { return }
      self?.replace(fresh)
    }
  }

  private func replace(_ day: BriefDayData) {
    let date = day.day.date
    guard data[date] != nil, data[date] != day else { return }
    data[date] = day
    rebuild(date)
  }

  /// Loads the stories of a day, which gives its pages their images and topics.
  private func enrich(_ date: String) {
    guard let day = data[date], !enriching.contains(date) else { return }
    enriching.insert(date)
    let ids = Array(day.day.digest.prefix(limit).compactMap(\.storyId))
    Task { [weak self, source] in
      let loaded = await source.items(ids)
      self?.finishEnriching(date, loaded)
    }
  }

  private func finishEnriching(_ date: String, _ loaded: [String: Item]) {
    guard data[date] != nil, !loaded.isEmpty else { return }
    items[date, default: [:]].merge(loaded) { _, new in new }
    rebuild(date)
  }

  private func rebuild(_ date: String) {
    guard let day = data[date], let index = sections.firstIndex(where: { $0.date == date }),
      let section = BriefDayBuilder.section(
        day, items: items[date] ?? [:], lang: lang, limit: limit, withImages: withImages)
    else { return }
    // The same pages again would still redraw the whole Feed.
    if sections[index] != section { sections[index] = section }
  }
}
