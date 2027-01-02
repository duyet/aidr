import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class TasteDeckLoader {
  private(set) var deck: [Item] = []
  private(set) var stories: [String: Item] = [:]

  func load(lang: Lang) async {
    if deck.isEmpty, let saved = await ContentClient.live.savedFeed() { adopt(saved.value, lang: lang) }
    if let loaded = try? await ContentClient.live.feed(lang: lang) { adopt(loaded.value, lang: lang) }
  }

  private func adopt(_ feed: Feed, lang: Lang) {
    stories = feed.itemsById
    let next = Taste.deck(feed.days.map(\.items), lang: lang)
    if next.map(\.id) != deck.map(\.id) { deck = next }
  }
}
