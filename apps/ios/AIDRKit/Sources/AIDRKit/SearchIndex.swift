import Foundation

/// A typed search, split into terms. A word is plain text ("anthropic"); a
/// hashtag ("#anthropic") asks for the story's tag first and still matches the
/// text. Case, accents and punctuation at the edges do not matter.
public struct SearchQuery: Equatable, Sendable {
  public struct Term: Equatable, Sendable {
    /// Folded: lowercase, no accents, no "đ". A hashtag's text has no "#".
    public let text: String
    public let isTag: Bool

    public init(text: String, isTag: Bool) {
      self.text = text
      self.isTag = isTag
    }
  }

  public let terms: [Term]

  public init(_ raw: String) {
    terms = raw.split(whereSeparator: \.isWhitespace).compactMap { token in
      let isTag = token.hasPrefix("#")
      let folded = SearchIndex.fold(String(token))
      let text = isTag ? SearchIndex.compact(folded) : SearchIndex.trimEdges(folded)
      return text.isEmpty ? nil : Term(text: text, isTag: isTag)
    }
  }

  public var isEmpty: Bool { terms.isEmpty }
}

/// A completion offered while the reader types.
public struct SearchSuggestion: Equatable, Sendable {
  public enum Kind: Sendable { case tag, topic }
  public let kind: Kind
  /// "#anthropic" or "Models": what the row shows (the topic in English; the
  /// view translates it).
  public let label: String
  /// Stories in the reader's language that carry it.
  public let count: Int
  /// The whole query with the typed fragment completed.
  public let completion: String
}

/// Local, instant search over every story the feed holds. Case and accents
/// do not matter: "nguoi" finds "Người", "dong" finds "đông". Small typos and
/// the start of a word match too. Titles and summaries are searched in the
/// reader's language only: EN and VI never stand in for each other.
public struct SearchIndex: Sendable {
  /// Folded text and its words.
  struct Field: Sendable {
    let text: String
    let words: [String]

    init(_ raw: String?) {
      text = SearchIndex.fold(raw ?? "")
      words = text.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init)
    }
  }

  struct Entry: Sendable {
    let item: Item
    let en: (title: Field, summary: Field)
    let vi: (title: Field, summary: Field)
    /// Tags and category, folded and stripped to letters and digits.
    let tagKeys: [String]
    let tags: Field
    /// The publisher's host and the people who posted it.
    let source: Field
  }

  let entries: [Entry]

  public init() { entries = [] }

  public init(feed: Feed) { self.init(items: feed.days.flatMap(\.items)) }

  public init(items: [Item]) {
    var seen = Set<String>()
    entries = items.filter { seen.insert($0.id).inserted }.map { item in
      let labels = item.tags + [item.category ?? ""]
      let source = ([TodayFormat.host(item.url) ?? ""] + item.sources.compactMap(\.author)).joined(separator: " ")
      return Entry(
        item: item,
        en: (Field(item.title(in: .en)), Field(item.summary)),
        vi: (Field(item.title(in: .vi)), Field(item.summaryVi)),
        tagKeys: labels.map { Self.compact(Self.fold($0)) }.filter { !$0.isEmpty },
        tags: Field(labels.joined(separator: " ")),
        source: Field(source))
    }
  }

  public var count: Int { entries.count }

  static func fold(_ text: String) -> String {
    text.folding(options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: nil)
      .replacingOccurrences(of: "đ", with: "d")
  }

  /// Letters and digits only: "open-source" and "opensource" are one tag.
  static func compact(_ folded: String) -> String {
    String(folded.filter { $0.isLetter || $0.isNumber })
  }

  /// Without the punctuation around it: "(openai)," is "openai".
  static func trimEdges(_ folded: String) -> String {
    let edge: (Character) -> Bool = { !$0.isLetter && !$0.isNumber }
    var chars = Substring(folded)
    while let first = chars.first, edge(first) { chars.removeFirst() }
    while let last = chars.last, edge(last) { chars.removeLast() }
    return String(chars)
  }

  // MARK: Search

  /// Stories in `lang` that match every term of `query` (AND). A term is
  /// scored in the best field it hits: title, then tag, then source, then
  /// summary; an exact word beats a word start, a part of a word and a typo.
  /// A hashtag also earns a bonus for an exact tag. Newer stories get a small
  /// boost that fades over weeks; ties keep the feed order.
  public func search(_ raw: String, lang: Lang, limit: Int = 500, now: Date = Date()) -> [Item] {
    let query = SearchQuery(raw)
    guard !query.isEmpty else { return [] }
    var hits: [(score: Double, index: Int, item: Item)] = []
    for (index, entry) in entries.enumerated() where entry.item.title(in: lang) != nil {
      var total = 0.0
      var matchedAll = true
      for term in query.terms {
        guard let score = Self.score(term, in: entry, lang: lang) else {
          matchedAll = false
          break
        }
        total += score
      }
      if matchedAll { hits.append((total + Self.recency(entry.item, now: now), index, entry.item)) }
    }
    hits.sort { $0.score != $1.score ? $0.score > $1.score : $0.index < $1.index }
    return hits.prefix(limit).map(\.item)
  }

  enum Tier: Int {
    case typo, part, start, exact
  }

  static func tier(_ key: String, in field: Field) -> Tier? {
    guard !key.isEmpty else { return nil }
    if field.words.contains(key) { return .exact }
    if field.words.contains(where: { $0.hasPrefix(key) }) { return .start }
    if key.count >= 2, field.text.contains(key) { return .part }
    let allowed = key.count >= 9 ? 2 : key.count >= 5 ? 1 : 0
    if allowed > 0, field.words.contains(where: { editDistance($0, key, within: allowed) }) { return .typo }
    return nil
  }

  static func score(_ term: SearchQuery.Term, in entry: Entry, lang: Lang) -> Double? {
    let text = lang == .vi ? entry.vi : entry.en
    var best: Double?
    func offer(_ tier: Tier?, _ table: [Double]) {
      guard let tier, table[tier.rawValue] > 0 else { return }
      best = max(best ?? 0, table[tier.rawValue])
    }
    //          typo, part, start, exact
    offer(tier(term.text, in: text.title), [3.5, 4, 7, 10])
    offer(tier(term.text, in: entry.tags), [3, 3, 6, 8])
    offer(tier(term.text, in: entry.source), [0, 1, 2, 2.5]) // no typos in a host
    offer(tier(term.text, in: text.summary), [1, 1, 2, 3])
    if term.isTag, entry.tagKeys.contains(term.text) { best = (best ?? 0) + 4 }
    return best
  }

  /// Up to 1.5 for a story published now, halved every week.
  static func recency(_ item: Item, now: Date) -> Double {
    guard let date = item.publishedDate else { return 0 }
    let days = max(0, now.timeIntervalSince(date)) / 86400
    return 1.5 * pow(0.5, days / 7)
  }

  /// Whether `a` and `b` are at most `limit` insertions, deletions or
  /// substitutions apart.
  static func editDistance(_ a: String, _ b: String, within limit: Int) -> Bool {
    let x = Array(a.unicodeScalars)
    let y = Array(b.unicodeScalars)
    if abs(x.count - y.count) > limit { return false }
    if x.isEmpty || y.isEmpty { return max(x.count, y.count) <= limit }
    var previous = Array(0...y.count)
    for i in 1...x.count {
      var row = [i] + Array(repeating: 0, count: y.count)
      for j in 1...y.count {
        row[j] = min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x[i - 1] == y[j - 1] ? 0 : 1))
      }
      previous = row
    }
    return previous[y.count] <= limit
  }

  // MARK: Suggestions

  /// Tags and topics that complete the word being typed, most used first:
  /// "anth" offers "#anthropic". Only stories in `lang` count.
  public func suggestions(for raw: String, lang: Lang, limit: Int = 6) -> [SearchSuggestion] {
    guard let last = raw.split(whereSeparator: \.isWhitespace).last, !raw.last!.isWhitespace else { return [] }
    let fragment = Self.compact(Self.fold(String(last)))
    guard fragment.count >= (last.hasPrefix("#") ? 1 : 2) else { return [] }
    let head = raw.dropLast(last.count).trimmingCharacters(in: .whitespaces)
    func completion(_ word: String) -> String { head.isEmpty ? word : "\(head) \(word)" }

    struct Candidate { var label: String; var count = 0; var kind: SearchSuggestion.Kind }
    var found: [String: Candidate] = [:]
    for entry in entries where entry.item.title(in: lang) != nil {
      var once = Set<String>()
      for tag in entry.item.tags {
        let key = Self.compact(Self.fold(tag))
        guard key.hasPrefix(fragment), once.insert("t" + key).inserted else { continue }
        found["t" + key, default: Candidate(label: "#" + tag.lowercased(), kind: .tag)].count += 1
      }
      if let category = entry.item.category, !category.isEmpty {
        let key = Self.compact(Self.fold(category))
        if key.hasPrefix(fragment), once.insert("c" + key).inserted {
          found["c" + key, default: Candidate(label: category, kind: .topic)].count += 1
        }
      }
    }
    return found.values
      .filter { $0.label.lowercased() != String(last).lowercased() }
      .sorted { $0.count != $1.count ? $0.count > $1.count : $0.label < $1.label }
      .prefix(limit)
      .map { SearchSuggestion(kind: $0.kind, label: $0.label, count: $0.count, completion: completion($0.label)) }
  }
}
