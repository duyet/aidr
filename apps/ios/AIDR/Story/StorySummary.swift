import AIDRKit
import SwiftUI

struct StorySummary: View {
  let item: Item
  let isComplete: Bool
  let lang: Lang
  let length: ReaderSummaryLength
  let scroll: StoryScroll

  private var paragraphs: [String] { StoryDetail.summary(item, lang: lang, length: length) }

  /// A story with nothing to say beyond its headline has no section, so the page does not promise one.
  var body: some View {
    if !paragraphs.isEmpty || !isComplete { section }
  }

  private var section: some View {
    VStack(alignment: .leading, spacing: Spacing.lg) {
      HStack(spacing: 6) {
        Circle().fill(Palette.signal).frame(width: 6, height: 6)
        Text("AI;DR")
          .font(.inter(13, .semibold, relativeTo: .footnote))
          .foregroundStyle(Palette.accent)
      }
      if paragraphs.isEmpty {
        ProgressView()
      } else {
        ForEach(Array(paragraphs.enumerated()), id: \.offset) { entry in
          StorySelectableText(
            scroll: scroll,
            text: StoryKeywordText.attributed(
              entry.element, tags: item.tags, size: 18, base: .regular, ink: Palette.body, style: .body)
          )
          .lineSpacing(8)
          .fixedSize(horizontal: false, vertical: true)
        }
      }
    }
    .frame(maxWidth: 620, alignment: .leading)
    .padding(.bottom, Spacing.xl)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-aidr")
  }
}
