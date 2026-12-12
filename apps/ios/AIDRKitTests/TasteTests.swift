import AIDRKit
import Foundation
import Testing

/// The phone learns taste by the same rules as the web. apps/web/src/lib/fixtures/taste-cases.json
/// holds the cases both run; its "note" says what an item names and how a reason is spelled.
struct TasteTests {
  private typealias Case = [String: Any]

  private func cases(_ group: String) throws -> [Case] {
    let apps = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let data = try Data(contentsOf: apps.appendingPathComponent("web/src/lib/fixtures/taste-cases.json"))
    let root = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
    return try #require(root[group] as? [Case])
  }

  private func story(_ over: Case) throws -> Item {
    var json: Case = [
      "url": "https://www.example.com/post", "title": "Quiet update", "category": "Other", "tags": [String](),
      "source_id": "hn", "source_lang": "en", "summary": "S", "title_vi": NSNull(), "summary_vi": NSNull(),
    ]
    for (key, value) in over { json[key] = value }
    return try APIClient.decode(Item.self, from: JSONSerialization.data(withJSONObject: json))
  }

  private func stories(_ list: Any?) throws -> [Item] {
    try (list as? [Case] ?? []).map(story)
  }

  private func profile(_ raw: Any?) throws -> TasteProfile {
    try JSONDecoder().decode(TasteProfile.self, from: JSONSerialization.data(withJSONObject: raw ?? [String: Any]()))
  }

  private func topics(_ names: Any?) throws -> [ReaderInterest] {
    try (names as? [String] ?? []).map { try #require(ReaderInterest(rawValue: $0), "unknown topic \($0)") }
  }

  private func numbers(_ raw: Any?) -> [String: Double] {
    (raw as? [String: NSNumber] ?? [:]).mapValues(\.doubleValue)
  }

  /// Weights as they stand on `day`, to three places.
  private func standing(_ profile: TasteProfile, _ day: Int) -> [String: Double] {
    profile.weights.mapValues { ((Taste.weight($0, on: day) * 1000) + 0.5).rounded(.down) / 1000 }
  }

  private func label(_ reason: TasteReason) -> String {
    switch reason {
    case .top: "top"
    case .picked(let topic): "picked:\(topic.rawValue)"
    case .learned(let key, let tier): "\(tier.rawValue):\(key)"
    case .explore: "explore"
    case .rank: "rank"
    }
  }

  @Test func signalsTeachTheWeightsTheWebDoes() throws {
    for c in try cases("signals") {
      let name = c["name"] as? String ?? ""
      let day = try #require(c["day"] as? Int)
      let signal = try #require(TasteSignal(rawValue: c["signal"] as? String ?? ""))
      let out = Taste.apply(signal, to: try story(c["item"] as? Case ?? [:]), in: try profile(c["profile"]), day: day)
      #expect(standing(out, day) == numbers(c["weights"]), "\(name)")
      #expect(out.hidden == (c["hidden"] as? [String] ?? []), "\(name)")
    }
  }

  @Test func arrangeOrdersAndExplainsLikeTheWeb() throws {
    for c in try cases("arrange") {
      let name = c["name"] as? String ?? ""
      let placed = Taste.arrange(
        try stories(c["items"]), interests: Set(try topics(c["interests"])),
        onlyMyTopics: c["onlyMyTopics"] as? Bool ?? false, profile: try profile(c["profile"]),
        day: try #require(c["day"] as? Int)
      ) { $0 }
      #expect(placed.map(\.entry.id) == (c["order"] as? [String] ?? []), "\(name)")
      let reasons = Dictionary(uniqueKeysWithValues: placed.map { ($0.entry.id, label($0.reason)) })
      for (id, expected) in c["reasons"] as? [String: String] ?? [:] {
        #expect(reasons[id] == expected, "\(name): \(id)")
      }
    }
  }

  @Test func theDeckIsTheWebsDeck() throws {
    for c in try cases("deck") {
      let name = c["name"] as? String ?? ""
      let days = try (c["days"] as? [Any] ?? []).map { try stories($0) }
      let lang = try #require(Lang(rawValue: c["lang"] as? String ?? ""))
      #expect(Taste.deck(days, lang: lang).map(\.id) == (c["ids"] as? [String] ?? []), "\(name)")
    }
  }

  @Test func theInterviewReadsAndSavesLikeTheWeb() throws {
    for c in try cases("interview") {
      let name = c["name"] as? String ?? ""
      let day = try #require(c["day"] as? Int)
      let cards = try (c["cards"] as? [Case] ?? []).map { card in
        TasteCard(
          item: try story(card["item"] as? Case ?? [:]),
          answer: try #require(TasteAnswer(rawValue: card["answer"] as? String ?? "")))
      }
      let read = c["read"] as? Case ?? [:]
      #expect(Taste.read(cards) == TasteRead(more: try topics(read["more"]), less: try topics(read["less"])), "\(name)")
      let kept = c["kept"] as? Case ?? [:]
      let out = Taste.applyInterview(
        .empty, interests: Set(try topics(c["interests"])), cards: cards,
        kept: TasteRead(more: try topics(kept["more"]), less: try topics(kept["less"])), day: day)
      #expect(standing(out.profile, day) == numbers(c["weights"]), "\(name)")
      #expect(out.interests == (try topics(c["followed"])), "\(name)")
      #expect(out.profile.interviewedDay == day, "\(name)")
      #expect(out.profile.hidden.isEmpty, "\(name)")
    }
  }

  @Test func aProfileRoundTripsThroughTheStore() throws {
    let suite = "taste-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = TasteStore(defaults: defaults)
    #expect(store.load() == .empty)
    let learned = Taste.apply(.hide, to: try story(["id": "a", "category": "Chips"]), in: .empty, day: 100)
    store.save(learned)
    #expect(store.load() == learned)
    #expect(!learned.hidden.isEmpty && !learned.weights.isEmpty)
    store.clear()
    #expect(store.load() == .empty)
  }

  @Test func junkInTheStoreLoadsAsEmpty() throws {
    let suite = "taste-junk-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = TasteStore(defaults: defaults)
    for junk in ["not json", "[1, 2]", "{\"version\": 2, \"weights\": {\"t:chips\": {\"v\": 3, \"day\": 1}}}"] {
      defaults.set(Data(junk.utf8), forKey: TasteStore.defaultsKey)
      #expect(store.load() == .empty, "\(junk)")
    }
    defaults.set("a string", forKey: TasteStore.defaultsKey)
    #expect(store.load() == .empty)
  }

  @Test func aStoredProfileDropsOnlyTheEntriesThatAreNotWeights() throws {
    let raw = """
      {"version": 1, "weights": {"t:chips": {"v": 2, "day": 100}, "chips": {"v": 2, "day": 100},
      "g:x": {"v": "2", "day": 100}}, "hidden": ["a", 4], "interviewedDay": "soon"}
      """
    let out = try JSONDecoder().decode(TasteProfile.self, from: Data(raw.utf8))
    #expect(out.weights == ["t:chips": TasteWeight(v: 2, day: 100)])
    #expect(out.hidden == ["a"])
    #expect(out.interviewedDay == nil)
  }

  @Test func anEmptyProfileOrdersLikeInterestsAlwaysDid() throws {
    let list = try [
      ("1", "Industry"), ("2", "Research"), ("3", "Legal"), ("4", "Funding"),
      ("5", "Research"), ("6", "Chips"), ("7", "Models"), ("8", "Open Source"),
    ].map { try story(["id": $0.0, "category": $0.1, "title": "Story \($0.0)"]) }
    let plain = Personalize.order(list, interests: [.papers, .openSource]) { $0 }
    let withEmpty = Personalize.order(list, interests: [.papers, .openSource], taste: .empty, day: 100) { $0 }
    #expect(plain.map(\.id) == ["1", "2", "3", "5", "8", "4", "6", "7"])
    #expect(withEmpty == plain)
    #expect(Personalize.order(list, interests: [], taste: .empty, day: 100) { $0 } == list)
  }
}
