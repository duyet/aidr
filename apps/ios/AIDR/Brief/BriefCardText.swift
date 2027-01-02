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

  var body: some View {
    let across = KeyFacts.across(widthClass, typeSize)
    ViewThatFits(in: .vertical) {
      row(facts)
      if facts.count > across { row(Array(facts.prefix(across))) }
      Color.clear.frame(height: 0)
    }
  }

  private func row(_ shown: [StoryCardText.Fact]) -> some View {
    Reserving(points: reserve) {
      KeyFacts(facts: shown, quiet: quiet)
        .padding(.top, Spacing.lg)
    }
  }
}

/// Asks for `points` more height than it takes, so `ViewThatFits` picks it only when that much stays free.
private struct Reserving: Layout {
  let points: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let child = subviews.first else { return .zero }
    var size = child.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
    if proposal.height == nil { size.height += points }
    return size
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: nil))
  }
}
