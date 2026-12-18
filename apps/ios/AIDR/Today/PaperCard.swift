import AIDRKit
import SwiftUI

struct PaperCard: View {
  let paper: PaperOfDay
  let lang: Lang
  let dismiss: () -> Void

  @Environment(\.storyOpener) private var opener

  var body: some View {
    HStack(alignment: .top, spacing: Spacing.xs) {
      Button {
        opener?.open(.paper(date: paper.date))
      } label: {
        VStack(alignment: .leading, spacing: Spacing.sm) {
          Text("Paper of the day")
            .font(.inter(12.5, .semibold, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
          PaperDocPreview(title: paper.title(lang), excerpt: paper.previewExcerpt(lang))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("paper-card")

      Button(action: dismiss) {
        Image(systemName: "xmark")
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang.pick("Ẩn bài báo hôm nay", "Hide today's paper"))
      .accessibilityIdentifier("paper-card-close")
    }
    .padding(.leading, Spacing.md)
    .padding(.vertical, Spacing.md)
    .padding(.trailing, Spacing.xs)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
  }
}
