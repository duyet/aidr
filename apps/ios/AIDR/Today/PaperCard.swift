import AIDRKit
import SwiftUI

/// A one-line link to today's paper, two stacked texts at accessibility sizes. The picture and the excerpt stay on the paper page.
struct PaperCard: View {
  let paper: PaperOfDay
  let lang: Lang
  let dismiss: () -> Void

  @Environment(\.storyOpener) private var opener
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let large = typeSize.isAccessibilitySize
    HStack(alignment: large ? .top : .center, spacing: Spacing.sm) {
      Button {
        opener?.open(.paper(date: paper.date))
      } label: {
        Group {
          if large {
            VStack(alignment: .leading, spacing: Spacing.xs) {
              kicker
              title
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, Spacing.xs)
          } else {
            HStack(spacing: Spacing.sm) {
              kicker.lineLimit(1)
              title.lineLimit(1)
              Spacer(minLength: 0)
              Image(systemName: "chevron.right")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(Palette.mutedForeground)
            }
          }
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
          .frame(width: large ? 44 : 32, height: large ? 44 : 32)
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

  private var kicker: some View {
    Text("Paper of the day")
      .font(.inter(12, .semibold, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
  }

  private var title: some View {
    Text(paper.title(lang))
      .font(.inter(14, .medium, relativeTo: .subheadline))
      .foregroundStyle(Palette.foreground)
  }
}
