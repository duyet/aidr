import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class StoryStore {
  private(set) var item: Item?
  private(set) var isComplete = false
  private(set) var failed = false
  private(set) var missing = false
  private(set) var fetchedAt: Date?
  private(set) var isOffline = false
  private(set) var isRefreshing = false

  let id: String
  private let content: ContentClient

  init(id: String, content: ContentClient = .live) {
    self.id = id
    self.content = content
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

  func load() async {
    if item == nil { paintFromCache() }
    if item == nil, let saved = await content.savedFeed() { item = saved.value.itemsById[id] }
    await update(force: false)
  }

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
