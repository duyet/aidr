import AIDRKit
import SwiftUI

/// The short headline and summary on a Feed story page. Its own view, so the page can load its
/// picture without building this text again.
struct BriefCardText: View {
  let card: StoryCardText
  let tags: [String]
  let learned: [String]
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var headlineFrames = KeywordFrames()
  @State private var summaryFrames = KeywordFrames()

  var body: some View {
    if typeSize.isAccessibilitySize {
      // The page does not scroll, so at these sizes a whole headline beats a cut summary.
      ViewThatFits(in: .vertical) {
        both
        headline.minimumScaleFactor(0.5)
      }
    } else {
      both
    }
  }

  private var both: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      headline
        .minimumScaleFactor(0.85)
        .layoutPriority(1)
      BriefStoryPage.text(
        card.summary, tags: tags, learned: learned,
        plain: .inter(16, relativeTo: .body), strong: .inter(16, .semibold, relativeTo: .body)
      )
      .lineSpacing(4)
      .minimumScaleFactor(0.85)
      .reportKeywordFrames(to: summaryFrames)
      .frame(maxWidth: .infinity, alignment: .leading)
      .keywordSearchMenu(summaryFrames, lang: lang)
    }
  }

  private var headline: some View {
    BriefStoryPage.text(
      card.headline, tags: tags, learned: learned,
      plain: .headline(24, .semibold, relativeTo: .title2), strong: .headline(24, .bold, relativeTo: .title2)
    )
    .lineSpacing(2)
    .reportKeywordFrames(to: headlineFrames)
    .frame(maxWidth: .infinity, alignment: .leading)
    .keywordSearchMenu(headlineFrames, lang: lang)
  }
}

/// The key facts on a Feed story page: all of them, the first row, or none, whichever leaves the
/// picture `reserve` points.
struct BriefPageFacts: View {
  let facts: [StoryCardText.Fact]
  let quiet: Color
  let reserve: CGFloat

  @Environment(\.horizontalSizeClass) private var widthClass
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.displayScale) private var displayScale

  var body: some View {
    let fit = BriefFactsFit(facts: facts, across: KeyFacts.across(widthClass, typeSize), scale: displayScale)
    let filling = BriefFactsFilling(fit: fit, reserve: reserve)
    filling {
      GeometryReader { geo in
        // Half a point covers the rounding to whole pixels.
        let count = fit.count(in: geo.size.height + 0.5, width: geo.size.width)
        if count > 0 {
          KeyFacts(facts: Array(facts.prefix(count)), quiet: quiet)
            .padding(.top, Spacing.lg)
        }
      }
    }
  }
}

/// How tall `KeyFacts` is under its gap, worked out from the text alone. Its sizes are the ones in `KeyFacts`.
struct BriefFactsFit: Sendable {
  private let facts: [StoryCardText.Fact]
  private let across: Int
  private let value: TextRuler
  private let label: TextRuler

  init(facts: [StoryCardText.Fact], across: Int, scale: CGFloat) {
    self.facts = facts
    self.across = across
    value = .headline(18, .semibold, relativeTo: .headline, evenDigits: true, scale: scale)
    label = .inter(12.5, relativeTo: .footnote, scale: scale)
  }

  /// All the facts, the first row, or none: the most that `height` has room for.
  func count(in height: CGFloat, width: CGFloat) -> Int {
    [facts.count, min(across, facts.count)].first { self.height($0, width: width) <= height } ?? 0
  }

  func height(_ count: Int, width: CGFloat) -> CGFloat {
    guard count > 0 else { return 0 }
    let columns = min(across, count)
    let cell = (width - Spacing.lg * CGFloat(columns - 1)) / CGFloat(columns)
    let shown = facts.prefix(count).map { value.height($0.value, width: cell) + 1 + label.height($0.label, width: cell) }
    let rows = stride(from: 0, to: count, by: columns).map { shown[$0..<min($0 + columns, count)].max() ?? 0 }
    return Spacing.lg + rows.reduce(0, +) + Spacing.md * CGFloat(rows.count - 1)
  }
}

/// As tall as the facts that leave `reserve` points free of what is offered.
private struct BriefFactsFilling: Layout {
  let fit: BriefFactsFit
  let reserve: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.replacingUnspecifiedDimensions().width
    let count = fit.count(in: (proposal.height ?? .infinity) - reserve, width: width)
    return CGSize(width: width, height: fit.height(count, width: width))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
  }
}
