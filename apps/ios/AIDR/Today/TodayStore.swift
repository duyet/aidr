import AIDRKit
import Foundation
import Observation

/// What Today lists under the day title.
enum TodayMode {
  case brief, ranked
}

/// Where "Load earlier day" stands.
enum EarlierPhase {
  case idle, loading, failed
  /// The server has no older day.
  case end
}

/// Today's edition: painted from the cached feed at once, then refreshed.
@MainActor
@Observable
final class TodayStore {
  private(set) var feed: Feed?
  /// Every story of the loaded days, for local search. Built on the first
  /// search: the store is built again with every RootView, and folding every
  /// story is not free.
  @ObservationIgnored private var index: SearchIndex?
  private(set) var isRefreshing = false
  /// Set when the last refresh failed; the screen keeps the cached feed.
  private(set) var refreshFailed = false
  /// When the server last confirmed the edition this phone holds, for "Offline · saved 07:12".
  private(set) var savedAt: Date?

  // Screen state lives here, not in the views, so a rebuilt page keeps the reader's place.
  /// The brief (the digest) or every ranked story.
  var mode: TodayMode = .brief
  /// The trending tag picked in the topic sheet, for this session only. The
  /// topics are the reader's interests, saved in ReaderPrefs.
  var tag: String?
  /// Digest rows on screen; nil follows the reader's digest count preference.
  var digestLimit: Int?
  /// The days the reader added under the brief, newest first.
  private(set) var earlierDays: [Day] = []
  private(set) var earlierPhase: EarlierPhase = .idle

  private let content: ContentClient

  /// Paints only with a feed this process already decoded. SwiftUI builds the
  /// store again on every RootView rebuild, so it must not read the disk here.
  init(content: ContentClient = .live) {
    self.content = content
    if let decoded = content.decodedFeed() {
      adopt(decoded)
    }
  }

  private func adopt(_ loaded: Loaded<Feed>) {
    // A new day starts the page over: yesterday is then the first earlier day.
    if loaded.value.days.first?.date != feed?.days.first?.date {
      earlierDays = []
      earlierPhase = .idle
    }
    feed = loaded.value
    index = nil
    savedAt = loaded.meta.validatedAt
  }

  /// Adds the day before the oldest one on the page: from the feed when it
  /// holds that day in full, else from the server.
  func loadEarlierDay() async {
    guard let feed, let today = feed.days.first?.date, earlierPhase != .loading, earlierPhase != .end else { return }
    let cursor = earlierDays.last?.date ?? today
    if let day = TodayMore.wholeDay(in: feed, before: cursor) {
      earlierDays.append(day)
      earlierPhase = .idle
      return
    }
    earlierPhase = .loading
    do {
      let day = try await content.api.earlierDay(before: cursor)
      // A refresh into a new day cleared the list while this was on its way.
      guard self.feed?.days.first?.date == today else { return }
      if let day { earlierDays.append(day) }
      earlierPhase = day == nil ? .end : .idle
    } catch {
      guard self.feed?.days.first?.date == today else { return }
      earlierPhase = .failed
    }
  }

  /// Stories of the loaded days that match `query` (`SearchIndex.search`).
  func search(_ query: String, lang: Lang) -> [Item] {
    searchIndex().search(query, lang: lang)
  }

  /// Stories close to `query` that `search` left out (`SearchIndex.similar`).
  func similar(_ query: String, lang: Lang, to hits: [Item]) -> [Item] {
    searchIndex().similar(query, lang: lang, to: hits)
  }

  /// Tags and topics that complete the word being typed.
  func suggestions(_ query: String, lang: Lang) -> [SearchSuggestion] {
    searchIndex().suggestions(for: query, lang: lang)
  }

  private func searchIndex() -> SearchIndex {
    let built = index ?? feed.map(SearchIndex.init(feed:)) ?? SearchIndex()
    index = built
    return built
  }

  /// Opening Today and returning to the app: a copy the server confirmed in the
  /// last two minutes is used as is, so the launch refresh and this call are
  /// one request. The cached edition stays on screen meanwhile.
  func refreshIfStale() async {
    await refresh(force: false)
  }

  /// Pull to refresh and Try again: ask the server (with the stored ETag). A
  /// request already in flight is joined, not repeated.
  func refresh() async {
    await refresh(force: true)
  }

  private func refresh(force: Bool) async {
    if feed == nil, let saved = await content.savedFeed() { adopt(saved) }
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      let loaded = try await content.feed(force: force)
      if loaded.value != feed { adopt(loaded) } else { savedAt = loaded.meta.validatedAt }
      refreshFailed = false
    } catch {
      refreshFailed = true
    }
  }
}
