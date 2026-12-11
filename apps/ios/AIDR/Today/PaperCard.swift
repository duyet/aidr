import AIDRKit
import SwiftUI

/// "Paper of the day" over the brief, only on a day with a pick: one compact
/// row that opens the paper, and a close button that hides it until the next
/// pick. Paper, never glass; one line of chrome, so the brief still starts
/// in the top third of Today.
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
          Image(systemName: "doc.text.magnifyingglass")
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(Palette.signalInk)
            .frame(width: 40, height: 40)
            .background(Palette.signal, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
            .accessibilityHidden(true)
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
      .accessibilityLabel(lang.pick("Ẩn paper hôm nay", "Hide today's paper"))
      .accessibilityIdentifier("paper-card-close")
    }
    .padding(.leading, Spacing.md)
    .padding(.vertical, Spacing.md)
    .padding(.trailing, Spacing.xs)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
  }
}
