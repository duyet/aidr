import AIDRKit
import Testing

struct TopicGlyphTests {
  @Test func everyCategoryHasItsOwnGlyph() {
    let symbols = Topic.categoryNames.map { TopicGlyph.symbol(forCategory: $0) }
    #expect(!symbols.contains(TopicGlyph.fallback))
    #expect(Set(symbols).count == symbols.count, "two categories share a glyph")
  }

  @Test func caseAndSpacesDoNotMatter() {
    #expect(TopicGlyph.symbol(forCategory: " open SOURCE ") == TopicGlyph.symbol(forCategory: "Open Source"))
  }

  @Test func unknownOrMissingFallsBack() {
    #expect(TopicGlyph.symbol(forCategory: nil) == TopicGlyph.fallback)
    #expect(TopicGlyph.symbol(forCategory: "Gossip") == TopicGlyph.fallback)
  }
}
