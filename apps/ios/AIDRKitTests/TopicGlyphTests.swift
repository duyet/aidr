import AIDRKit
import Testing

struct TopicGlyphTests {
  @Test func everyCategoryHasAGlyph() {
    let symbols = Topic.categoryNames.map { TopicGlyph.symbol(forCategory: $0) }
    #expect(!symbols.contains(TopicGlyph.fallback))
  }

  /// A story's placeholder and the topic chip that covers it show one icon:
  /// the table is `ReaderInterest.symbol`, defined once.
  @Test func aCategoryWearsTheSymbolOfItsTopic() throws {
    for name in Topic.categoryNames {
      let key = name.lowercased()
      let interest = try #require(ReaderInterest.allCases.first { $0.categories.contains(key) }, "\(name) has no topic")
      #expect(TopicGlyph.symbol(forCategory: name) == interest.symbol, "\(name)")
    }
  }

  @Test func caseAndSpacesDoNotMatter() {
    #expect(TopicGlyph.symbol(forCategory: " open SOURCE ") == TopicGlyph.symbol(forCategory: "Open Source"))
  }

  @Test func unknownOrMissingFallsBack() {
    #expect(TopicGlyph.symbol(forCategory: nil) == TopicGlyph.fallback)
    #expect(TopicGlyph.symbol(forCategory: "Gossip") == TopicGlyph.fallback)
  }
}
