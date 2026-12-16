import AIDRKit
import SwiftUI

struct PaperCard: View {
  let paper: PaperOfDay
  let lang: Lang
  let dismiss: () -> Void

  @Environment(\.storyOpener) private var opener

  var body: some View {
    HStack(spacing: Spacing.md) {
      Button {
        opener?.open(.paper(date: paper.date))
      } label: {
        HStack(spacing: Spacing.md) {
          PaperThumbView(spec: paper.thumb, radius: Radius.mark * 2)
            .frame(width: 72)
          VStack(alignment: .leading, spacing: 2) {
            Text(lang.pick("Paper trong ngày", "Paper of the day"))
              .font(.inter(12.5, .semibold, relativeTo: .caption))
              .foregroundStyle(Palette.mutedForeground)
            Text(paper.title(lang))
              .font(.headline(15.5, .semibold, relativeTo: .subheadline))
              .foregroundStyle(Palette.foreground)
              .lineLimit(2)
              .multilineTextAlignment(.leading)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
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
