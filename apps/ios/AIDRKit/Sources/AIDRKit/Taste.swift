import Foundation

public struct TasteWeight: Codable, Equatable, Sendable {
  public var v: Double
  public var day: Int

  public init(v: Double, day: Int) {
    self.v = v
    self.day = day
  }
}

public struct TasteProfile: Codable, Equatable, Sendable {
  public static let empty = TasteProfile()

  public private(set) var version = 1
  public var weights: [String: TasteWeight]
  public var hidden: [String]
  public var interviewedDay: Int?

  public init(weights: [String: TasteWeight] = [:], hidden: [String] = [], interviewedDay: Int? = nil) {
    self.weights = weights
    self.hidden = hidden
    self.interviewedDay = interviewedDay
  }

  enum CodingKeys: String, CodingKey { case version, weights, hidden, interviewedDay }

  public init(from decoder: Decoder) throws {
    weights = [:]
    hidden = []
    interviewedDay = nil
    let c = try decoder.container(keyedBy: CodingKeys.self)
    guard (try? c.decodeIfPresent(Int.self, forKey: .version)) == 1 else { return }
    let raw = (try? c.decodeIfPresent([String: Lossy<TasteWeight>].self, forKey: .weights)) ?? [:]
    var kept: [String: TasteWeight] = [:]
    for (key, entry) in raw where Taste.isKey(key) {
      if let weight = entry.value { kept[key] = weight }
    }
    weights = Taste.prune(kept, day: 0)
    let ids = (try? c.decodeIfPresent([Lossy<String>].self, forKey: .hidden)) ?? []
    hidden = Array(ids.compactMap(\.value).prefix(Taste.maxHidden))
    interviewedDay = try? c.decodeIfPresent(Int.self, forKey: .interviewedDay)
  }

  private struct Lossy<Value: Decodable & Sendable>: Decodable, Sendable {
    let value: Value?

    init(from decoder: Decoder) throws {
      value = try? Value(from: decoder)
    }
  }
}

public enum TasteSignal: String, CaseIterable, Sendable {
  case like, unlike, hide, unhide, less, open, read
}

public enum TasteTier: String, Sendable {
  case more, neutral, less
}

public enum TasteReason: Equatable, Sendable {
  case top
  case picked(ReaderInterest)
  case learned(key: String, tier: TasteTier)
  case explore
  case rank
}

public enum TasteAnswer: String, Sendable {
  case like, hide, skip
}

public struct TasteCard: Sendable {
  public var item: Item
  public var answer: TasteAnswer

  public init(item: Item, answer: TasteAnswer) {
    self.item = item
    self.answer = answer
  }
}

public struct TasteRead: Equatable, Sendable {
  public var more: [ReaderInterest]
  public var less: [ReaderInterest]

  public init(more: [ReaderInterest], less: [ReaderInterest]) {
    self.more = more
    self.less = less
  }
}

public struct TasteAffinity: Equatable, Sendable {
  public var value: Double
  public var up: String?
  public var down: String?
}

public enum Taste {
  public static let topicShare = 1.0
  public static let tagShare = 0.5
  public static let sourceShare = 0.1
  public static let halfLifeDays = 30.0
  public static let clamp = 8.0
  public static let threshold = 2.5
  public static let exploreEvery = 5
  public static let maxKeys = 200
  public static let maxHidden = 500
  public static let deckSize = 8
  public static let deckMin = 6
  public static let deckPerSource = 2
  public static let deckSmallDay = 12

  public static func delta(_ signal: TasteSignal) -> Double {
    switch signal {
    case .like: 3
    case .unlike: -3
    case .hide: -2
    case .unhide: 2
    case .less: -4
    case .open: 1
    case .read: 0.5
    }
  }

  public static func day(_ date: Date) -> Int {
    Int((date.timeIntervalSince1970 / 86_400).rounded(.down))
  }

  static func isKey(_ key: String) -> Bool {
    key.count > 2 && key.first.map { "tgs".contains($0) } == true && key.dropFirst().first == ":"
  }

  static func topics(of item: Item) -> [ReaderInterest] {
    ReaderInterest.allCases.filter { $0.matches(item) }
  }

  public static func keys(for item: Item) -> [(key: String, share: Double)] {
    var seen = Set<String>()
    let tags = item.tags.map { $0.lowercased() }.filter { seen.insert($0).inserted }
    var out = topics(of: item).map { (key: "t:\($0.rawValue)", share: topicShare) }
    out += tags.map { (key: "g:\($0)", share: tagShare) }
    if let source = item.sourceId, !source.isEmpty { out.append((key: "s:\(source)", share: sourceShare)) }
    return out
  }

  public static func weight(_ weight: TasteWeight?, on day: Int) -> Double {
    guard let weight else { return 0 }
    let age = max(0, day - weight.day)
    return weight.v * pow(0.5, Double(age) / halfLifeDays)
  }

  private static func round3(_ value: Double) -> Double {
    (value * 1000 + 0.5).rounded(.down) / 1000
  }

  static func prune(_ weights: [String: TasteWeight], day: Int) -> [String: TasteWeight] {
    guard weights.count > maxKeys else { return weights }
    let strongest = weights.sorted { a, b in
      let sa = abs(weight(a.value, on: day))
      let sb = abs(weight(b.value, on: day))
      return sa == sb ? a.key < b.key : sa > sb
    }
    return Dictionary(uniqueKeysWithValues: strongest.prefix(maxKeys).map { ($0.key, $0.value) })
  }

  private static func bump(_ weights: [String: TasteWeight], item: Item, delta: Double, day: Int) -> [String: TasteWeight] {
    var next = weights
    for (key, share) in keys(for: item) {
      let v = weight(next[key], on: day) + delta * share
      next[key] = TasteWeight(v: round3(max(-clamp, min(clamp, v))), day: day)
    }
    return prune(next, day: day)
  }

  public static func apply(_ signal: TasteSignal, to item: Item, in profile: TasteProfile, day: Int) -> TasteProfile {
    let others = profile.hidden.filter { $0 != item.id }
    var next = profile
    next.weights = bump(profile.weights, item: item, delta: delta(signal), day: day)
    switch signal {
    case .hide: next.hidden = Array(([item.id] + others).prefix(maxHidden))
    case .unhide: next.hidden = others
    default: break
    }
    return next
  }

  public static func affinity(_ item: Item, in profile: TasteProfile, day: Int) -> TasteAffinity {
    var best = 0.0
    var worst = 0.0
    var up: String?
    var down: String?
    for (key, _) in keys(for: item) {
      let v = weight(profile.weights[key], on: day)
      if v > best {
        best = v
        up = key
      } else if v < worst {
        worst = v
        down = key
      }
    }
    return TasteAffinity(value: best + worst, up: up, down: down)
  }

  public static func tier(
    _ item: Item, interests: Set<ReaderInterest>, profile: TasteProfile, day: Int
  ) -> (tier: TasteTier, reason: TasteReason) {
    let found = affinity(item, in: profile, day: day)
    if let down = found.down, found.value <= -threshold {
      return (.less, .learned(key: down, tier: .less))
    }
    if let topic = firstFollowed(item, interests) { return (.more, .picked(topic)) }
    if let up = found.up, found.value >= threshold { return (.more, .learned(key: up, tier: .more)) }
    return (.neutral, .rank)
  }

  private static func firstFollowed(_ item: Item, _ interests: Set<ReaderInterest>) -> ReaderInterest? {
    ReaderInterest.allCases.first { interests.contains($0) && $0.matches(item) }
  }

  public static func arrange<T>(
    _ list: [T], interests: Set<ReaderInterest>, onlyMyTopics: Bool, profile: TasteProfile, day: Int,
    keepTop: Int = Personalize.keepTop, item: (T) -> Item?
  ) -> [(entry: T, reason: TasteReason)] {
    let hidden = Set(profile.hidden)
    let shown = list.filter { entry in item(entry).map { !hidden.contains($0.id) } ?? true }
    if onlyMyTopics && !interests.isEmpty {
      return shown.compactMap { entry -> (entry: T, reason: TasteReason)? in
        guard let story = item(entry), let topic = firstFollowed(story, interests) else { return nil }
        return (entry: entry, reason: .picked(topic))
      }
    }
    var out: [(entry: T, reason: TasteReason)] = shown.prefix(keepTop).map { (entry: $0, reason: TasteReason.top) }
    var more: [(entry: T, reason: TasteReason)] = []
    var neutral: [(entry: T, reason: TasteReason)] = []
    var less: [(entry: T, reason: TasteReason)] = []
    for entry in shown.dropFirst(keepTop) {
      guard let story = item(entry) else {
        neutral.append((entry: entry, reason: .rank))
        continue
      }
      let placed = tier(story, interests: interests, profile: profile, day: day)
      switch placed.tier {
      case .more: more.append((entry: entry, reason: placed.reason))
      case .neutral: neutral.append((entry: entry, reason: placed.reason))
      case .less: less.append((entry: entry, reason: placed.reason))
      }
    }
    var explored = 0
    var slot = 0
    for placed in more {
      slot += 1
      if slot % exploreEvery == 0 && explored < neutral.count {
        out.append((entry: neutral[explored].entry, reason: .explore))
        explored += 1
        slot += 1
      }
      out.append(placed)
    }
    out += neutral.dropFirst(explored)
    out += less
    return out
  }

  private static func readable(_ item: Item, _ lang: Lang) -> Bool {
    func filled(_ text: String?) -> Bool { text?.isEmpty == false }
    return lang == .vi
      ? filled(item.titleVi) && filled(item.summaryVi)
      : item.sourceLang != "vi" && filled(item.summary)
  }

  public static func deck(_ days: [[Item]], lang: Lang, size: Int = deckSize) -> [Item] {
    let today = days.first ?? []
    let pool = (today.count < deckSmallDay ? today + (days.dropFirst().first ?? []) : today)
      .filter { readable($0, lang) }
    let topicsById = Dictionary(pool.map { ($0.id, topics(of: $0)) }, uniquingKeysWith: { first, _ in first })
    var volume: [ReaderInterest: Int] = [:]
    for ids in topicsById.values {
      for id in ids { volume[id, default: 0] += 1 }
    }
    let order = ReaderInterest.allCases.enumerated()
      .filter { volume[$0.element] != nil }
      .sorted { a, b in
        let va = volume[a.element] ?? 0
        let vb = volume[b.element] ?? 0
        return va == vb ? a.offset < b.offset : va > vb
      }
      .map(\.element)
    var deck: [Item] = []
    var taken = Set<String>()
    var perSource: [String: Int] = [:]
    var grew = true
    while grew && deck.count < size {
      grew = false
      for topic in order {
        if deck.count >= size { break }
        guard
          let next = pool.first(where: {
            !taken.contains($0.id) && (topicsById[$0.id] ?? []).contains(topic)
              && perSource[$0.sourceId ?? "", default: 0] < deckPerSource
          })
        else { continue }
        deck.append(next)
        taken.insert(next.id)
        perSource[next.sourceId ?? "", default: 0] += 1
        grew = true
      }
    }
    return deck.count >= deckMin ? deck : []
  }

  public static func read(_ cards: [TasteCard]) -> TasteRead {
    var likes: [ReaderInterest: Int] = [:]
    var hides: [ReaderInterest: Int] = [:]
    for card in cards {
      for topic in topics(of: card.item) {
        switch card.answer {
        case .like: likes[topic, default: 0] += 1
        case .hide: hides[topic, default: 0] += 1
        case .skip: break
        }
      }
    }
    return TasteRead(
      more: ReaderInterest.allCases.filter { likes[$0, default: 0] > hides[$0, default: 0] },
      less: ReaderInterest.allCases.filter { hides[$0] != nil && likes[$0] == nil })
  }

  public static func applyInterview(
    _ profile: TasteProfile, interests: Set<ReaderInterest>, cards: [TasteCard], kept: TasteRead, day: Int
  ) -> (profile: TasteProfile, interests: [ReaderInterest]) {
    var weights = profile.weights
    for card in cards {
      switch card.answer {
      case .like: weights = bump(weights, item: card.item, delta: delta(.like), day: day)
      case .hide: weights = bump(weights, item: card.item, delta: delta(.hide), day: day)
      case .skip: break
      }
    }
    let asked = read(cards)
    for topic in asked.more + asked.less where !kept.more.contains(topic) && !kept.less.contains(topic) {
      weights["t:\(topic.rawValue)"] = nil
    }
    for topic in kept.less {
      let key = "t:\(topic.rawValue)"
      if weight(weights[key], on: day) > -threshold {
        weights[key] = TasteWeight(v: delta(.less), day: day)
      }
    }
    let follow = interests.union(kept.more)
    var next = profile
    next.weights = weights
    next.interviewedDay = day
    return (next, ReaderInterest.allCases.filter { follow.contains($0) })
  }
}

public struct TasteStore {
  public static let defaultsKey = "aidr.taste"

  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  public func load() -> TasteProfile {
    guard let data = defaults.data(forKey: Self.defaultsKey),
      let profile = try? JSONDecoder().decode(TasteProfile.self, from: data)
    else { return .empty }
    return profile
  }

  public func save(_ profile: TasteProfile) {
    guard let data = try? JSONEncoder().encode(profile) else { return }
    defaults.set(data, forKey: Self.defaultsKey)
  }

  public func clear() {
    defaults.removeObject(forKey: Self.defaultsKey)
  }
}
