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
/// reader's language only. The one exception: a "#..." query also matches as a
/// phrase in a tag or in either headline, like Today's tag filter. Results
/// still show in the reader's language only.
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
  /// A hashtag also earns a bonus for an exact tag, and a "#..." query also
  /// matches as one phrase, the way trending chips are picked. Newer stories get
  /// a small boost that fades over weeks; ties keep the feed order.
  public func search(_ raw: String, lang: Lang, limit: Int = 500, now: Date = Date()) -> [Item] {
    let query = SearchQuery(raw)
    guard !query.isEmpty else { return [] }
    let phrase = Self.tagPhrase(raw)
    var hits: [(score: Double, index: Int, item: Item)] = []
    for (index, entry) in entries.enumerated() where entry.item.title(in: lang) != nil {
      let byTerms = Self.score(query.terms, in: entry, lang: lang)
      let byPhrase = phrase.flatMap { Self.score(phrase: $0, in: entry) }
      guard let total = [byTerms, byPhrase].compactMap({ $0 }).max() else { continue }
      hits.append((total + Self.recency(entry.item, now: now), index, entry.item))
    }
    hits.sort { $0.score != $1.score ? $0.score > $1.score : $0.index < $1.index }
    return hits.prefix(limit).map(\.item)
  }

  /// Stories close to `raw` that are not in `hits`: they match some of its
  /// words, or share two tags with the best hits. A rare word or tag counts for
  /// more than a common one, and one in a third of the stories counts for
  /// nothing.
  ///
  /// With no hit at all the search relaxes, so a reader never lands on a bare
  /// "No results": a word may also match the other language's headline or
  /// summary (at half weight), a common word counts when nothing rarer
  /// matched, and the closest stories lend their tags. Only stories with a
  /// headline in `lang` are offered, as in `search`.
  public func similar(_ raw: String, lang: Lang, to hits: [Item], limit: Int = 10, now: Date = Date()) -> [Item] {
    let pool = entries.enumerated().filter { $0.element.item.title(in: lang) != nil }
    let common = max(pool.count, 30) / 3
    func rarity(_ uses: Int) -> Double { log(1 + Double(pool.count) / Double(uses)) }
    let loose = hits.isEmpty

    var perTerm: [[(index: Int, score: Double)]] = []
    for term in SearchQuery(raw).terms where term.text.count >= 2 && !term.text.allSatisfy(\.isNumber) {
      let matches = pool.compactMap { index, entry in
        (loose ? Self.looseScore(term, in: entry, lang: lang) : Self.score(term, in: entry, lang: lang))
          .map { (index: index, score: $0) }
      }
      if !matches.isEmpty { perTerm.append(matches) }
    }
    let rare = perTerm.filter { $0.count <= common }
    var words: [Int: Double] = [:]
    let counted = loose && rare.isEmpty ? perTerm : rare
    for matches in counted {
      for match in matches { words[match.index, default: 0] += match.score * rarity(matches.count) }
    }

    let found = Set(hits.map(\.id))
    // The best hits lend their tags; with none, the stories closest by words do.
    let closest: [String] = words.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
      .prefix(5).map { entries[$0.key].item.id }
    let best = Set(loose ? closest : hits.prefix(5).map(\.id))
    var uses: [String: Int] = [:]
    for (_, entry) in pool {
      for tag in Set(entry.tagKeys) { uses[tag, default: 0] += 1 }
    }
    let near = Set(pool.filter { best.contains($0.element.item.id) }.flatMap { $0.element.tagKeys })
      .filter { uses[$0, default: 0] <= common }

    var out: [(score: Double, index: Int, item: Item)] = []
    for (index, entry) in pool where !found.contains(entry.item.id) {
      let shared = near.intersection(entry.tagKeys)
      let match = words[index]
      guard match != nil || shared.count >= 2 else { continue }
      let score = (match ?? 0) + shared.reduce(0) { $0 + rarity(uses[$1, default: 1]) }
      out.append((score + Self.recency(entry.item, now: now), index, entry.item))
    }
    out.sort { $0.score != $1.score ? $0.score > $1.score : $0.index < $1.index }
    return out.prefix(limit).map(\.item)
  }

  /// A term's score in `lang`, or half its score in the other language's
  /// headline and summary, whichever is higher. Tags and the source are shared.
  static func looseScore(_ term: SearchQuery.Term, in entry: Entry, lang: Lang) -> Double? {
    let other: Lang = lang == .vi ? .en : .vi
    let own = score(term, in: entry, lang: lang)
    let across = score(term, in: entry, lang: other).map { $0 / 2 }
    return [own, across].compactMap { $0 }.max()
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

  /// The sum over `terms`, or nil when one of them misses.
  static func score(_ terms: [SearchQuery.Term], in entry: Entry, lang: Lang) -> Double? {
    var total = 0.0
    for term in terms {
      guard let one = Self.score(term, in: entry, lang: lang) else { return nil }
      total += one
    }
    return total
  }

  /// The whole of a "#..." query, folded: a trending tag can be several words
  /// ("#AI Attacks Force 7").
  static func tagPhrase(_ raw: String) -> String? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed.hasPrefix("#") else { return nil }
    let phrase = fold(String(trimmed.dropFirst())).trimmingCharacters(in: .whitespaces)
    return phrase.count >= 2 ? phrase : nil
  }

  /// What put the chip on screen (`TodayStories.hasTag`): the story is tagged
  /// with the phrase, or a headline says it. Both headlines count, because a
  /// tag is a name and chips are drawn from both.
  static func score(phrase: String, in entry: Entry) -> Double? {
    if entry.tagKeys.contains(compact(phrase)) { return 12 }
    if entry.en.title.text.contains(phrase) || entry.vi.title.text.contains(phrase) { return 7 }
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
