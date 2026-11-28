import AIDRKit
import SwiftUI

/// The AI;DR summary: generous line spacing, a readable measure, selectable.
struct StorySummary: View {
  let item: Item
  let isComplete: Bool
  let lang: Lang

  private var paragraphs: [String] { StoryDetail.summary(item, lang: lang) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.lg) {
      HStack(spacing: 6) {
        Circle().fill(Palette.signal).frame(width: 6, height: 6)
        Text("AI;DR")
          .font(.mono(11.5, weight: .bold))
          .tracking(1.1)
          .foregroundStyle(Palette.accent)
      }
      if !paragraphs.isEmpty {
        ForEach(Array(paragraphs.enumerated()), id: \.offset) { entry in
          Text(
            StoryKeywordText.attributed(
              entry.element, tags: item.tags, size: 18, base: .regular, ink: Palette.body, style: .body)
          )
          .lineSpacing(8)
          .fixedSize(horizontal: false, vertical: true)
          .textSelection(.enabled)
        }
      } else if !isComplete {
        ProgressView()
      } else {
        Text(
          lang == .vi
            ? "Chưa có bản tóm tắt AI;DR tiếng Việt cho tin này." : "No English AI;DR for this story yet."
        )
        .font(.inter(15, relativeTo: .callout))
        .foregroundStyle(Palette.mutedForeground)
      }
    }
    .frame(maxWidth: 620, alignment: .leading)
    .padding(.bottom, Spacing.xl)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-aidr")
  }
}
