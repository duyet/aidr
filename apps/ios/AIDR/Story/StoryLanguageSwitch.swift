import AIDRKit
import SwiftUI

/// "Tiếng Việt | English" over a Vietnamese reader's story: switches the
/// headline and the AI;DR between the story's two columns. A column the story
/// does not have is greyed out, never filled from the other language.
struct StoryLanguageSwitch: View {
  let item: Item
  let shown: Lang
  let choose: (Lang) -> Void

  var body: some View {
    HStack(spacing: 2) {
      segment(.vi, "Tiếng Việt")
      segment(.en, "English")
    }
    .padding(2)
    .background(Palette.muted, in: Capsule())
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-language")
  }

  private func segment(_ column: Lang, _ title: String) -> some View {
    let on = shown == column
    let available = StoryDetail.hasText(item, lang: column)
    return Button {
      choose(column)
    } label: {
      Text(title)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(on ? Palette.foreground : Palette.mutedForeground)
        .padding(.horizontal, Spacing.md)
        .frame(minHeight: 32)
        .background {
          if on {
            Capsule().fill(Palette.background).shadow(color: .black.opacity(0.08), radius: 2, y: 1)
          }
        }
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .disabled(!available)
    .opacity(available ? 1 : 0.4)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier("story-lang-\(column.rawValue)")
  }
}
