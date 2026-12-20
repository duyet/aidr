import AIDRKit
import SwiftUI

/// A one-line link to today's paper. The picture and the excerpt stay on the paper page.
struct PaperCard: View {
  let paper: PaperOfDay
  let lang: Lang
  let dismiss: () -> Void

  @Environment(\.storyOpener) private var opener

  var body: some View {
    HStack(spacing: Spacing.sm) {
      Button {
        opener?.open(.paper(date: paper.date))
      } label: {
        HStack(spacing: Spacing.sm) {
          Text("Paper of the day")
            .font(.inter(12, .semibold, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(1)
          Text(paper.title(lang))
            .font(.inter(14, .medium, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
            .lineLimit(1)
          Spacer(minLength: 0)
          Image(systemName: "chevron.right")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(Palette.mutedForeground)
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("paper-card")

      Button(action: dismiss) {
        Image(systemName: "xmark")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .frame(width: 32, height: 32)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang.pick("Ẩn bài báo hôm nay", "Hide today's paper"))
      .accessibilityIdentifier("paper-card-close")
    }
    .padding(.leading, Spacing.md)
    .padding(.vertical, Spacing.xs)
    .padding(.trailing, Spacing.xs)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
  }
}
