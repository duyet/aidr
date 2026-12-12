import AIDRKit
import Testing

struct HighlightMemoTests {
  @Test func aKeptSplitFollowsTheLearnedKeywords() {
    let text = "Zyphra ships a small model"
    #expect(Highlight.keywords(text).allSatisfy { $0.kind == nil })
    let learned = Highlight.keywords(text, learned: ["Zyphra"])
    #expect(learned.first?.text == "Zyphra")
    #expect(learned.first?.kind == .entity)
    #expect(Highlight.keywords(text, learned: ["Zyphra"]) == learned)
    #expect(Highlight.keywords(text).allSatisfy { $0.kind == nil }, "the plain split is kept apart")
  }
}
