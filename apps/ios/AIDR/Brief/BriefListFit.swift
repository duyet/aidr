import AIDRKit
import SwiftUI

/// How tall the story list of a Feed page is for each `PageList`, worked out from the text alone.
/// The numbers are the ones `BriefTopStories.section` and `BriefTopRow` draw with; `BriefListFitTests` compares them.
struct BriefListFit: Sendable {
  private let heading: CGFloat
  /// The line over the headline: the story's number in `mono`, then its topic if it has one.
  private let number: CGFloat
  private let numberAndTopic: CGFloat
  private let headline: TextRuler
  private let summary: TextRuler
  private let stories: [BriefStory]

  init(stories: [BriefStory], title: String, scale: CGFloat) {
    self.stories = stories
    heading = TextRuler.inter(13, .semibold, relativeTo: .footnote, scale: scale)
      .height(title, width: .greatestFiniteMagnitude, lines: 1)
    let digits = TextRuler.mono(11, .medium, scale: scale)
    number = TextRuler.line([digits])
    numberAndTopic = TextRuler.line([digits, .inter(12, .medium, relativeTo: .caption, scale: scale)])
    headline = .inter(16, .medium, relativeTo: .body, scale: scale)
    summary = .inter(13.5, relativeTo: .footnote, scale: scale)
  }

  /// The fullest list `size` has room for, or the shortest one.
  func list(_ lists: [FeedLayout.PageList], in size: CGSize) -> FeedLayout.PageList? {
    // Every list starts at the first story, so each text is measured once for all of them.
    let most = FeedLayout.PageList(
      stories: lists.map(\.stories).max() ?? 0, summaries: lists.map(\.summaries).max() ?? 0)
    let measured = rows(most, width: size.width)
    return FeedLayout.pageList(lists, height: size.height) { total($0, measured) }
  }

  func height(_ list: FeedLayout.PageList, width: CGFloat) -> CGFloat {
    total(list, rows(list, width: width))
  }

  private struct Row {
    var plain: CGFloat
    /// With its summary.
    var full: CGFloat
  }

  private func rows(_ list: FeedLayout.PageList, width: CGFloat) -> [Row] {
    let words = width - BriefThumb.side - Spacing.md * 2
    func row(_ words: CGFloat) -> CGFloat { max(BriefThumb.side, words) + 20 }
    return stories.prefix(list.stories).enumerated().map { index, story in
      let eyebrow = story.row.topic == nil ? number : numberAndTopic
      let lead = eyebrow + 3 + headline.height(story.listHeadline, width: words, lines: story.listHeadlineLines)
      guard index < list.summaries, let text = story.row.card?.summary else {
        return Row(plain: row(lead), full: row(lead))
      }
      return Row(plain: row(lead), full: row(lead + 3 + summary.height(text, width: words)))
    }
  }

  /// The title and its gap, the rows, and a hairline between two rows.
  private func total(_ list: FeedLayout.PageList, _ rows: [Row]) -> CGFloat {
    var height = heading + Spacing.xs * 2
    for (index, row) in rows.prefix(list.stories).enumerated() {
      if index > 0 { height += 0.5 + Spacing.xs * 2 }
      height += index < list.summaries ? row.full : row.plain
    }
    return height
  }
}

extension BriefStory {
  var listHeadline: String { row.card?.headline ?? BriefDeck.teaser(row.text, maxLength: 120) ?? row.text }

  /// The line limit holds for the brief's own sentence. A short headline is always shown whole.
  var listHeadlineLines: Int? { row.card == nil ? 2 : nil }
}

/// Takes the height it is offered, and never less than the `least` list needs.
/// A stack asks every child how small it can get. `ViewThatFits` answered by building every list, since none
/// fits in no height. This answers with a number.
struct BriefListFilling: Layout {
  let fit: BriefListFit
  let least: FeedLayout.PageList?

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let size = proposal.replacingUnspecifiedDimensions()
    guard let least, size.height < .infinity else { return size }
    return CGSize(width: size.width, height: max(size.height, fit.height(least, width: size.width)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
  }
}
