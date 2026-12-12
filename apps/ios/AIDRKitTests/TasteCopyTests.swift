import AIDRKit
import Testing

/// The taste test's sentence and the "Why this story?" lines are the words of
/// plans/personalization-2026-12.md, sections 4.3 and 5.5, in one language each.
struct TasteCopyTests {
  @Test func theSentenceNamesWhatTheReaderLikedAndWhatTheyDidNot() {
    let read = TasteRead(more: [.chips, .safety], less: [.policy])
    #expect(
      TasteCopy.sentence(read, lang: .en) == "You lean toward Chips & infra and AI safety. Policy & law, not so much.")
    #expect(
      TasteCopy.sentence(read, lang: .vi) == "Bạn nghiêng về Chip và hạ tầng, An toàn AI. Chính sách, pháp lý thì ít thôi.")
  }

  @Test func theSentenceReadsOnItsOwnWhenOnlyOneSideIsLeft() {
    #expect(TasteCopy.sentence(TasteRead(more: [.chips], less: []), lang: .en) == "You lean toward Chips & infra.")
    #expect(TasteCopy.sentence(TasteRead(more: [], less: [.policy]), lang: .en) == "Policy & law, not so much.")
    #expect(TasteCopy.sentence(TasteRead(more: [], less: [.policy]), lang: .vi) == "Chính sách, pháp lý thì ít thôi.")
    #expect(TasteCopy.sentence(TasteRead(more: [], less: []), lang: .en) == nil)
  }

  @Test func threeTopicsAreJoinedWithACommaThenAnd() {
    let read = TasteRead(more: [.papers, .chips, .safety], less: [])
    #expect(TasteCopy.sentence(read, lang: .en) == "You lean toward Papers & research, Chips & infra and AI safety.")
  }

  @Test func theLeadCountsTheCardsInTheReadersLanguage() {
    #expect(TasteCopy.lead(count: 8, lang: .en) == "Eight stories from today. Like the ones you'd read, hide the ones you wouldn't.")
    #expect(TasteCopy.lead(count: 8, lang: .vi) == "Tám tin hôm nay. Thích tin bạn sẽ đọc, ẩn tin bạn sẽ bỏ qua.")
    #expect(TasteCopy.lead(count: 6, lang: .en).hasPrefix("Six stories"))
    #expect(TasteCopy.lead(count: 7, lang: .vi).hasPrefix("Bảy tin"))
  }

  @Test func eachReasonHasALineInBothLanguagesAndNeverTheOther() {
    let reasons: [TasteReason] = [
      .top, .picked(.chips), .learned(key: "t:chips", tier: .more), .learned(key: "g:nvidia", tier: .less), .explore, .rank,
    ]
    for reason in reasons {
      let en = TasteCopy.why(reason, lang: .en)
      let vi = TasteCopy.why(reason, lang: .vi)
      #expect(!en.isEmpty && !vi.isEmpty && en != vi, "\(reason)")
    }
    #expect(TasteCopy.why(.picked(.chips), lang: .en) == "You follow Chips & infra.")
    #expect(TasteCopy.why(.picked(.chips), lang: .vi) == "Bạn theo dõi Chip và hạ tầng.")
    #expect(TasteCopy.why(.rank, lang: .en) == "In today's order.")
  }

  @Test func aLearnedReasonNamesTheTopicTheTagOrTheSource() {
    #expect(
      TasteCopy.why(.learned(key: "t:chips", tier: .more), lang: .en) == "You've liked or opened stories on Chips & infra.")
    #expect(
      TasteCopy.why(.learned(key: "g:nvidia", tier: .less), lang: .en)
        == "Lower down because you asked for less on nvidia.")
    #expect(
      TasteCopy.why(.learned(key: "s:techmeme", tier: .more), lang: .vi) == "Bạn hay thích hoặc mở tin về techmeme.")
  }
}
