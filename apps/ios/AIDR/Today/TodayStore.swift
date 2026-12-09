import AIDRKit
import Foundation
import Observation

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
  var query = ""
  /// Counts `openSearch` calls, so the view opens the search field again for the same text.
  private(set) var searchToken = 0
  var category: String?
  var tag: String?
  /// Digest rows on screen; nil follows the reader's digest count preference.
  var digestLimit: Int?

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
    feed = loaded.value
    index = nil
    savedAt = loaded.meta.validatedAt
  }

  /// Stories of the loaded days that match `query` (`SearchIndex.search`).
  func search(_ query: String, lang: Lang) -> [Item] {
    searchIndex().search(query, lang: lang)
  }

  /// Tags and topics that complete the word being typed.
  func suggestions(_ query: String, lang: Lang) -> [SearchSuggestion] {
    searchIndex().suggestions(for: query, lang: lang)
  }

  /// A tapped hashtag or keyword: Today shows the results for `query`.
  func openSearch(_ query: String) {
    self.query = query
    searchToken += 1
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
