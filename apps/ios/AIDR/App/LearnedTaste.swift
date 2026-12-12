import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class LearnedTaste {
  static let shared = LearnedTaste()

  private(set) var profile: TasteProfile

  private let store: TasteStore

  init(store: TasteStore = TasteStore()) {
    self.store = store
    profile = store.load()
  }

  var hidden: Set<String> { Set(profile.hidden) }

  func record(_ signal: TasteSignal, _ item: Item, now: Date = .now) {
    replace(Taste.apply(signal, to: item, in: profile, day: Taste.day(now)))
  }

  func record(_ signal: TasteSignal, id: String, now: Date = .now) {
    guard let item = Self.item(id) else { return }
    record(signal, item, now: now)
  }

  func replace(_ next: TasteProfile) {
    guard next != profile else { return }
    profile = next
    store.save(next)
  }

  func reset() {
    profile = .empty
    store.clear()
  }

  func unhideAll(known stories: [String: Item], now: Date = .now) {
    var next = profile
    for id in profile.hidden {
      if let item = stories[id] { next = Taste.apply(.unhide, to: item, in: next, day: Taste.day(now)) }
    }
    next.hidden = []
    replace(next)
  }

  private static func item(_ id: String) -> Item? {
    let client = ContentClient.live
    return client.decodedFeed()?.value.itemsById[id] ?? client.cachedStory(id)?.value
  }
}
