import AIDRKit
import SwiftUI

/// The four styles side by side. One tap sets the background, fonts, colors and layout together.
struct PresetCards: View {
  @Bindable var store: ReaderPrefsStore
  let lang: Lang

  @Environment(\.colorScheme) private var scheme
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let current = store.prefs.preset
    let columns = Array(repeating: GridItem(.flexible(), spacing: Spacing.sm), count: typeSize.isAccessibilitySize ? 2 : 4)
    LazyVGrid(columns: columns, spacing: Spacing.sm) {
      ForEach(ReaderPreset.allCases) { preset in
        PresetCard(preset: preset, selected: current == preset, lang: lang, systemScheme: scheme) {
          withAnimation(Motion.spring) { store.prefs = preset.apply(to: store.prefs) }
        }
      }
    }
    .padding(.vertical, Spacing.sm)
    .sensoryFeedback(.selection, trigger: current)
  }
}

private struct PresetCard: View {
  let preset: ReaderPreset
  let selected: Bool
  let lang: Lang
  let systemScheme: ColorScheme
  let choose: () -> Void

  var body: some View {
    let prefs = preset.apply(to: ReaderPrefs())
    let look = Palette.of(prefs)
    let shape = RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
    Button(action: choose) {
      VStack(alignment: .leading, spacing: 0) {
        Text("Aa")
          .font(.system(size: 22, weight: .semibold, design: prefs.headFont.design))
          .foregroundStyle(look.foreground)
          .dynamicTypeSize(.large)
        // The hidden letter keeps the line's height when a long name shrinks, so the cards stay equal.
        ZStack(alignment: .leading) {
          Text("A").hidden()
          Text(preset.title(lang))
            .minimumScaleFactor(0.7)
        }
        .font(.inter(12.5, .semibold, relativeTo: .caption))
        .foregroundStyle(look.foreground)
        .lineLimit(1)
      }
      .padding(.horizontal, 10)
      .padding(.vertical, Spacing.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(look.background, in: shape)
      .overlay { shape.strokeBorder(Palette.border, lineWidth: 1) }
      .environment(\.colorScheme, prefs.appearance.colorScheme ?? systemScheme)
      .overlay {
        RoundedRectangle(cornerRadius: Radius.picture + 3, style: .continuous)
          .strokeBorder(Palette.accent, lineWidth: 2)
          .padding(-3)
          .opacity(selected ? 1 : 0)
      }
      .contentShape(shape)
    }
    .buttonStyle(PressableRowStyle())
    .animation(Motion.quick, value: selected)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(preset.title(lang) + ". " + preset.blurb(lang))
    .accessibilityAddTraits(selected ? AccessibilityTraits([.isSelected, .isButton]) : .isButton)
    .accessibilityIdentifier("settings-preset-\(preset.rawValue)")
  }
}
