import Foundation
import Testing

@testable import AIDRKit

/// The short text the pipeline writes for a story, and which text a row shows.
struct StoryCardTests {
  private static var good: [String: Any] {
    [
      "headline": "A short headline", "summary": "One whole sentence.", "more": NSNull(),
      "facts": [["value": "6.5%", "label": "of members"]],
    ]
  }

  /// The saved production feed, which is older than the cards, with `briefCards` put in.
  private func decoded(_ cards: Any) throws -> Feed {
    try APIClient.decode(Feed.self, from: Self.body(cards))
  }

  private static func body(_ cards: Any) throws -> Data {
    var json = try #require(try JSONSerialization.jsonObject(with: Fixtures.data("feed")) as? [String: Any])
    json["briefCards"] = cards
    return try JSONSerialization.data(withJSONObject: json)
  }

  private func leadID(_ lang: Lang = .en) throws -> String {
    try #require(Digest.rows(try Fixtures.feed(), lang: lang).first?.itemId)
  }

  @Test func aCardGivesTheRowItsHeadlineSummaryAndFacts() throws {
    let id = try leadID()
    let feed = try decoded([id: ["text": ["en": Self.good]]])
    let row = try #require(Digest.rows(feed, lang: .en).first)
    let item = feed.itemsById[id]
    #expect(row.headline == "A short headline")
    #expect(TodayDigest.title(row, item: item, lang: .en) == "A short headline")
    #expect(TodayDigest.detail(row, item: item, lang: .en)?.text == "One whole sentence.")
    #expect(row.card?.more == nil)
    #expect(row.card?.facts.map(\.value) == ["6.5%"])
    #expect(row.card?.facts.map(\.label) == ["of members"])
  }

  @Test func aCardInOneLanguageNeverShowsInTheOther() throws {
    let id = try leadID(.vi)
    let feed = try decoded([id: ["text": ["en": Self.good]]])
    let plain = try #require(Digest.rows(try Fixtures.feed(), lang: .vi).first)
    let row = try #require(Digest.rows(feed, lang: .vi).first)
    #expect(row == plain, "a Vietnamese reader keeps today's text")
    #expect(row.headline == plain.text)
  }

  @Test func aStoryWithNoCardKeepsTodaysText() throws {
    let plain = Digest.rows(try Fixtures.feed(), lang: .en)
    let feed = try decoded([try leadID(): ["text": ["en": Self.good]]])
    let rows = Digest.rows(feed, lang: .en)
    #expect(Array(rows.dropFirst()) == Array(plain.dropFirst()))
    let row = try #require(rows.dropFirst().first { $0.itemId != nil })
    let item = try #require(row.itemId.flatMap { feed.itemsById[$0] })
    #expect(row.headline == row.text)
    #expect(TodayDigest.title(row, item: item, lang: .en) == item.title(in: .en))
  }

  @Test func aBadCardCostsOnlyItself() throws {
    var noSummary = Self.good
    noSummary["summary"] = nil
    var blank = Self.good
    blank["headline"] = "  "
    var mixedFacts = Self.good
    mixedFacts["facts"] = [["value": "1"], "x", ["value": "", "label": "n"], ["value": "9", "label": "kept"]] as [Any]
    var oddFacts = Self.good
    oddFacts["facts"] = "none"
    let feed = try decoded([
      "a": "not a card", "b": ["sources": "x"], "c": ["text": ["en": noSummary, "vi": Self.good]],
      "d": ["text": ["en": blank]], "e": ["text": ["en": mixedFacts, "fr": Self.good]], "f": ["text": ["en": oddFacts]],
    ] as [String: Any])
    let plain = try Fixtures.feed()
    #expect(feed.days == plain.days, "the stories are untouched")
    for id in ["a", "b", "c", "d"] { #expect(feed.card(id, lang: .en) == nil) }
    #expect(feed.card("c", lang: .vi) != nil)
    #expect(feed.card("e", lang: .en)?.facts.map(\.label) == ["kept"])
    #expect(feed.card("f", lang: .en)?.facts.isEmpty == true)
  }

  @Test func cardsOfTheWrongTypeAndAnOlderSavedFeedStillLoad() throws {
    let old = try Fixtures.feed()
    #expect(old.briefCards.isEmpty)
    for odd in [NSNull(), "x", [1, 2]] as [Any] { #expect(try decoded(odd) == old) }
  }

  @Test func atMostFourFacts() throws {
    var many = Self.good
    many["facts"] = (1...6).map { ["value": "\($0)", "label": "fact"] }
    let feed = try decoded(["a": ["text": ["en": many]]])
    #expect(feed.card("a", lang: .en)?.facts.map(\.value) == ["1", "2", "3", "4"])
  }

  /// The server sends the cards of one language, so a reader who changes language cannot wait for the
  /// saved feed to grow old.
  @Test func theFeedIsAskedForInTheReadersLanguage() async throws {
    let id = try leadID()
    let bodies = [
      "en": try Self.body([id: ["text": ["en": Self.good]]]), "vi": try Self.body([id: ["text": ["vi": Self.good]]]),
    ]
    let server = StubServer { request in
      let query = request.url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
      let lang = query.first { $0.name == "lang" }?.value ?? ""
      return bodies[lang].map { Reply(headers: ["ETag": "\"\(lang)\""], body: $0) } ?? Reply(status: 400)
    }
    let dir = FileManager.default.temporaryDirectory.appending(path: "cards-" + UUID().uuidString)
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    let english = try await content.feed(lang: .en).value
    #expect(english.card(id, lang: .en) != nil)
    _ = try await content.feed(lang: .en)
    #expect(server.requests.count == 1, "the saved feed is fresh and holds this reader's cards")
    let vietnamese = try await content.feed(lang: .vi).value
    #expect(vietnamese.card(id, lang: .vi) != nil)
    #expect(server.requests.count == 2)
  }
}
