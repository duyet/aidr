import AIDRKit
import Foundation
import Observation

/// Today's edition: painted from the cached feed at once, then refreshed.
@MainActor
@Observable
final class TodayStore {
  private(set) var feed: Feed?
  /// Every story of the loaded days, for local search.
  private(set) var index = SearchIndex()
  private(set) var isRefreshing = false
  /// Set when the last refresh failed; the screen keeps the cached feed.
  private(set) var refreshFailed = false
  /// When the server last confirmed the edition this phone holds, for "Offline · saved 07:12".
  private(set) var savedAt: Date?

  // Screen state lives here, not in the views, so a rebuilt page keeps the reader's place.
  var query = ""
  var category: String?
  var tag: String?
  /// Digest rows on screen; nil follows the reader's digest count preference.
  var digestLimit: Int?

  private let content: ContentClient

  init(content: ContentClient = .live) {
    self.content = content
    if let cached = content.cachedFeed() {
      adopt(cached)
    }
  }

  private func adopt(_ loaded: Loaded<Feed>) {
    feed = loaded.value
    index = SearchIndex(feed: loaded.value)
    savedAt = loaded.meta.validatedAt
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
