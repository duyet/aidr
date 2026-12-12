import AIDRKit
import Foundation
import Observation

/// What this iPhone has learned of the reader's taste. One copy, read from
/// `TasteStore` once and written back at every change, so every place that
/// teaches it or reads it sees the same profile. It never leaves the phone.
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

  /// The ids of the stories the reader hid. Today's lists leave them out.
  var hidden: Set<String> { Set(profile.hidden) }

  func record(_ signal: TasteSignal, _ item: Item, now: Date = .now) {
    replace(Taste.apply(signal, to: item, in: profile, day: Taste.day(now)))
  }

  /// For a place that holds only the story's id: the story comes from the feed
  /// in memory, else from its saved copy. A story that is in neither teaches nothing.
  func record(_ signal: TasteSignal, id: String, now: Date = .now) {
    guard let item = Self.item(id) else { return }
    record(signal, item, now: now)
  }

  func replace(_ next: TasteProfile) {
    guard next != profile else { return }
    profile = next
    store.save(next)
  }

  /// Followed topics stay: the reader chose those by hand.
  func reset() {
    profile = .empty
    store.clear()
  }

  /// Takes every hidden story back. A story the feed still holds also gives back
  /// what hiding it taught; one that left the feed only leaves the hidden list.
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
