import AIDRKit
import Foundation
import Observation

/// The stories the taste test is dealt from: the saved edition at once, then the
/// edition after a check, the same read the tabs make (one request, shared).
/// The deck stays empty until the edition is in, and when it cannot fill six
/// cards in the reader's language, so the screens that offer the test stay quiet.
@MainActor
@Observable
final class TasteDeckLoader {
  private(set) var deck: [Item] = []
  /// Every story of the loaded days by id, to take hidden ones back.
  private(set) var stories: [String: Item] = [:]

  func load(lang: Lang) async {
    if deck.isEmpty, let saved = await ContentClient.live.savedFeed() { adopt(saved.value, lang: lang) }
    if let loaded = try? await ContentClient.live.feed() { adopt(loaded.value, lang: lang) }
  }

  private func adopt(_ feed: Feed, lang: Lang) {
    stories = feed.itemsById
    // A deck already dealt stays as it is, so a card the reader answered never changes under them.
    let next = Taste.deck(feed.days.map(\.items), lang: lang)
    if next.map(\.id) != deck.map(\.id) { deck = next }
  }
}
