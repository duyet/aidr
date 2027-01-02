import Foundation

/// The short text written once for a story of the brief, in one language.
public struct StoryCardText: Decodable, Sendable, Equatable {
  public static let maxFacts = 4

  public var headline: String
  /// One or two sentences that add to the headline.
  public var summary: String
  /// What is left to say, when the story has more.
  public var more: String?
  /// The strongest first.
  public var facts: [Fact]

  public struct Fact: Decodable, Sendable, Equatable {
    public var value: String
    public var label: String

    enum CodingKeys: String, CodingKey { case value, label }

    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      value = try c.words(.value)
      label = try c.words(.label)
    }
  }

  enum CodingKeys: String, CodingKey { case headline, summary, more, facts }

  /// Without a headline or a summary there is no card, and the story keeps the brief's own sentence.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    headline = try c.words(.headline)
    summary = try c.words(.summary)
    more = try? c.words(.more)
    let all = (try? c.decodeLossy(Fact.self, forKey: .facts)) ?? []
    facts = Array(all.prefix(Self.maxFacts))
  }
}

/// A story's card in each language it was written in. A missing language stays missing.
public struct BriefCard: Decodable, Sendable, Equatable {
  public var text: [Lang: StoryCardText]

  enum CodingKeys: String, CodingKey { case text }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    text = [:]
    for (name, card) in try c.decode([String: Lossy<StoryCardText>].self, forKey: .text) {
      if let lang = Lang(rawValue: name), let card = card.value { text[lang] = card }
    }
  }
}

/// A dictionary value that fails to decode is nil, so it does not take the others with it.
struct Lossy<Value: Decodable>: Decodable {
  let value: Value?

  init(from decoder: Decoder) throws { value = try? Value(from: decoder) }
}

extension KeyedDecodingContainer {
  fileprivate func words(_ key: Key) throws -> String {
    let text = try decode(String.self, forKey: key).trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else {
      throw DecodingError.dataCorruptedError(forKey: key, in: self, debugDescription: "empty text")
    }
    return text
  }
}

extension Feed {
  public func card(_ storyId: String?, lang: Lang) -> StoryCardText? {
    storyId.flatMap { briefCards[$0]?.text[lang] }
  }

  /// The server sends the cards of the language asked for, so a feed saved before the reader changed
  /// language holds only the other ones.
  func lacksCards(in lang: Lang) -> Bool {
    let written = briefCards.values.filter { !$0.text.isEmpty }
    return !written.isEmpty && !written.contains { $0.text[lang] != nil }
  }
}
