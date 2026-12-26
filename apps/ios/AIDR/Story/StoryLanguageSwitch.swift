import AIDRKit
import SwiftUI

/// One compact capsule, "EN / VI", in the story's top bar. The shown language is bold.
struct StoryLanguageSwitch: View {
  let item: Item
  let shown: Lang
  let choose: (Lang) -> Void

  var body: some View {
    HStack(spacing: 0) {
      segment(.en, "EN", "English")
      Text("/")
        .font(.inter(13, .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground.opacity(0.5))
        .accessibilityHidden(true)
      segment(.vi, "VI", "Tiếng Việt")
    }
    .padding(.horizontal, Spacing.xs)
    // Tinted with the page color: clear glass over a light picture hid the other language in dark mode.
    .background {
      Color.clear.aidrGlass(.tinted(Palette.background.opacity(0.75), interactive: false), in: Capsule())
        .padding(.vertical, 6)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-language")
  }

  private func segment(_ column: Lang, _ short: String, _ name: String) -> some View {
    let on = shown == column
    let available = StoryDetail.hasText(item, lang: column)
    return Button {
      choose(column)
    } label: {
      Text(short)
        .font(.inter(13, on ? .bold : .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground.opacity(on ? 1 : 0.75))
        .padding(.horizontal, Spacing.sm)
        .frame(minWidth: 40, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(!available)
    .opacity(available ? 1 : 0.4)
    .accessibilityLabel(name)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier("story-lang-\(column.rawValue)")
  }
}
