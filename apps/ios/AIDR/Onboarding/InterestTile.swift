import AIDRKit
import SwiftUI

/// One topic as a tile: its symbol, name and blurb, and a check when picked.
/// The setup's interests step and the taste test's result draw the same tile.
struct InterestTile: View {
  let interest: ReaderInterest
  let selected: Bool
  let lang: Lang
  let identifier: String
  let toggle: () -> Void

  var body: some View {
    Button(action: toggle) {
      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .top) {
          Image(systemName: interest.symbol)
            .font(.system(size: 20, weight: .medium))
            .foregroundStyle(Palette.topic(interest.color))
            .accessibilityHidden(true)
          Spacer()
          Image(systemName: selected ? "checkmark.circle.fill" : "circle")
            .font(.system(size: 18, weight: .semibold))
            .foregroundStyle(selected ? Palette.accent : Palette.border)
            .accessibilityHidden(true)
        }
        Text(interest.title(lang))
          .font(.inter(15, .semibold, relativeTo: .subheadline))
          .fixedSize(horizontal: false, vertical: true)
        Text(interest.blurb(lang))
          .font(.inter(12.5, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
          .fixedSize(horizontal: false, vertical: true)
      }
      .padding(Spacing.md)
      .frame(maxWidth: .infinity, minHeight: 104, alignment: .topLeading)
      .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
          .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2 : 1)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .sensoryFeedback(.selection, trigger: selected)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(selected ? AccessibilityTraits([.isSelected, .isButton]) : .isButton)
    .accessibilityIdentifier(identifier)
  }
}
