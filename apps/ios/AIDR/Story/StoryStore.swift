import AIDRKit
import Foundation
import Observation

/// One story: painted from the cache (or the feed's copy) at once, then refreshed.
@MainActor
@Observable
final class StoryStore {
  private(set) var item: Item?
  /// False while `item` is only the feed's copy, which may lack the summary and sources.
  private(set) var isComplete = false
  /// Set when no copy exists and the fetch failed.
  private(set) var failed = false
  /// Set with `failed` when the server has no such story (404 or 410): it was
  /// taken down, and the connection is not to blame.
  private(set) var missing = false
  /// When `item` was last fetched from the server.
  private(set) var fetchedAt: Date?
  /// True when the last refresh failed and the screen shows a saved copy.
  private(set) var isOffline = false
  /// True while a fetch runs, for the Try again button's spinner.
  private(set) var isRefreshing = false

  let id: String
  private let content: ContentClient

  init(id: String, content: ContentClient = .live) {
    self.id = id
    self.content = content
    // The first frame has to be the story. Waiting for `.task` is why the next
    // page was blank for a moment after a swipe.
    paintFromCache()
  }

  private func paintFromCache() {
    if let cached = content.cachedStory(id) {
      item = cached.value
      fetchedAt = cached.meta.fetchedAt
      isComplete = true
    } else if let partial = content.decodedFeed()?.value.itemsById[id] {
      item = partial
    }
  }

  /// Paints from the cache at once, then asks for the story unless a copy was
  /// checked in the last ten minutes. The screen is never blanked to reload.
  func load() async {
    if item == nil { paintFromCache() }
    if item == nil, let saved = await content.savedFeed() { item = saved.value.itemsById[id] }
    await update(force: false)
  }

  /// On app foreground and on pull to refresh: asks the server, with the stored ETag.
  func refresh() async {
    await update(force: true)
  }

  private func update(force: Bool) async {
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      let loaded = try await content.story(id, force: force)
      item = loaded.value
      isComplete = true
      failed = false
      missing = false
      isOffline = false
      fetchedAt = loaded.meta.fetchedAt
    } catch {
      isOffline = item != nil
      failed = item == nil
      if case .http(let status)? = error as? APIError {
        missing = failed && (status == 404 || status == 410)
      } else {
        missing = false
      }
    }
  }
}
