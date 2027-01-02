import SwiftUI
import Testing
import UIKit

@testable import AIDR
@testable import AIDRKit

/// The Feed chooses how many stories a page shows from heights it works out. They have to be the heights SwiftUI
/// draws, or a page shows a story too few or runs over its end.
@MainActor
struct BriefListFitTests {
  private func story(_ position: Int, headline: String, summary: String?, topic: String? = "models") throws -> BriefStory {
    var row = DigestRow(
      rank: position, text: headline, topic: topic, topicColor: nil, tags: [], thumbnail: nil,
      itemId: "item-\(position)", extraCount: 0, category: nil)
    if let summary {
      let json = try JSONSerialization.data(withJSONObject: ["headline": headline, "summary": summary])
      row.card = try JSONDecoder().decode(StoryCardText.self, from: json)
    }
    return BriefStory(day: nil, row: row, position: position, total: 4)
  }

  private func drawn(_ view: some View, width: CGFloat) -> CGFloat {
    let host = UIHostingController(rootView: view.environment(AppState()).frame(width: width))
    return host.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
  }

  private func check(_ stories: [BriefStory], lang: Lang, summaries: Bool) {
    let view = BriefTopStories(stories: stories, lang: lang, idPrefix: "t", onOpen: { _ in })
    let title = lang == .vi ? "Tin chính" : "Top stories"
    let fit = BriefListFit(stories: stories, title: title, scale: 3)
    for list in FeedLayout.pageLists(pad: false, summaries: summaries) {
      for width: CGFloat in [272, 327, 354, 680] {
        let real = drawn(view.section(list), width: width)
        let worked = fit.height(list, width: width)
        #expect(abs(real - worked) <= 1, "\(list) at \(width): drawn \(real), worked out \(worked)")
      }
    }
  }

  private func inEveryTextSize(_ body: () throws -> Void) rethrows {
    let saved = ReaderStyle.current
    defer { ReaderStyle.current = saved }
    for size in [ReaderTextSize.small, .large, .xxxLarge] {
      var prefs = ReaderPrefs()
      prefs.textSize = size
      ReaderStyle.current = prefs
      try body()
    }
  }

  @Test func shortCardsAreAsTallAsTheyAreDrawn() throws {
    let stories = try [
      story(1, headline: "code-vad achieves SOTA accuracy with only 18 KiB of C code",
        summary: "Researchers introduced code-vad, a 17.9 KiB pure-C streaming VAD that achieves state-of-the-art accuracy without neural networks or external runtimes."),
      story(2, headline: "Short one", summary: "One line."),
      story(3, headline: "The European Commission plans to review EU copyright rules", summary: nil),
      story(4, headline: "A model", summary: "Two sentences here. The second one is long enough to wrap on any phone."),
    ]
    inEveryTextSize { check(stories, lang: .en, summaries: true) }
  }

  /// Three lines of headline are taller than the picture, so the number over them counts.
  @Test func aStoryWithoutATopicIsAsTallAsItIsDrawn() throws {
    let stories = try (1...4).map {
      try story($0, headline: "code-vad achieves SOTA accuracy with only 18 KiB of C code", summary: "One line.", topic: nil)
    }
    inEveryTextSize { check(stories, lang: .en, summaries: true) }
  }

  @Test func theBriefsOwnSentenceStopsAtTwoLines() throws {
    let long = "Ủy ban châu Âu dự định xem xét lại các quy tắc bản quyền để các nhà xuất bản, nhạc sĩ và những người giữ quyền khác thương lượng công bằng hơn với các phòng thí nghiệm AI"
    let stories = try [long, "Ngắn", long, long].enumerated().map {
      try story($0.offset + 1, headline: $0.element, summary: nil)
    }
    inEveryTextSize { check(stories, lang: .vi, summaries: false) }
  }

  @Test func keyFactsAreAsTallAsTheyAreDrawn() throws {
    let json = [
      ["value": "17.9 KiB", "label": "library size"], ["value": "1,532", "label": "lines of C99"],
      ["value": "857", "label": "Gaussian parameters, which is a label long enough to wrap on a phone"],
      ["value": "$1,111,111,111", "label": "pure-C RTF"],
    ]
    let facts = try JSONDecoder().decode([StoryCardText.Fact].self, from: JSONSerialization.data(withJSONObject: json))
    inEveryTextSize {
      let fit = BriefFactsFit(facts: facts, across: 2, scale: 3)
      for count in 1...4 {
        for width: CGFloat in [272, 327, 354] {
          let view = KeyFacts(facts: Array(facts.prefix(count))).padding(.top, Spacing.lg)
            .environment(\.horizontalSizeClass, .compact)
          let real = drawn(view, width: width)
          let worked = fit.height(count, width: width)
          #expect(abs(real - worked) <= 1, "\(count) facts at \(width): drawn \(real), worked out \(worked)")
        }
      }
    }
  }

  @Test func keyFactsShowWholeRowsOrNothing() throws {
    let json = (1...4).map { ["value": "\($0)", "label": "fact"] }
    let facts = try JSONDecoder().decode([StoryCardText.Fact].self, from: JSONSerialization.data(withJSONObject: json))
    let fit = BriefFactsFit(facts: facts, across: 2, scale: 3)
    #expect(fit.count(in: fit.height(4, width: 300), width: 300) == 4)
    #expect(fit.count(in: fit.height(4, width: 300) - 1, width: 300) == 2)
    #expect(fit.count(in: fit.height(2, width: 300) - 1, width: 300) == 0)
  }
}
