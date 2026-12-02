import AIDRKit
import SwiftUI

/// Style presets, the top of the sheet: iOS, Newspaper, E-ink and Night. Each
/// card previews its own look, drawn with that preset's palette and fonts, not
/// the one on screen. A preset sets several preferences at once; once the
/// reader changes one of them the header says "Custom".
struct PresetSection: View {
  @Bindable var store: ReaderPrefsStore
  let lang: Lang

  @Environment(\.colorScheme) private var scheme

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    let current = store.prefs.preset
    Section {
      LazyVGrid(
        columns: [GridItem(.flexible(), spacing: Spacing.md), GridItem(.flexible())], spacing: Spacing.md
      ) {
        ForEach(ReaderPreset.allCases) { preset in
          PresetCard(preset: preset, selected: current == preset, lang: lang, systemScheme: scheme) {
            withAnimation(Motion.spring) { store.prefs = preset.apply(to: store.prefs) }
          }
        }
      }
      .padding(.vertical, Spacing.xs)
      .sensoryFeedback(.selection, trigger: current)
    } header: {
      HStack {
        SettingsHeader(text: t("Phong cách", "Style"), lang: lang)
        Spacer()
        if current == nil {
          Text(t("Tùy chỉnh", "Custom"))
            .font(.inter(12, .semibold, relativeTo: .caption))
            .foregroundStyle(Palette.accent)
            .textCase(nil)
            .accessibilityIdentifier("settings-preset-custom")
        }
      }
    } footer: {
      SettingsFootnote(
        text: t(
          "Một phong cách đặt nhiều lựa chọn cùng lúc. Bạn vẫn đổi từng mục ở dưới.",
          "A style sets several choices at once. You can still change each one below."))
    }
    .listRowBackground(Color.clear)
    .listRowInsets(EdgeInsets(top: Spacing.sm, leading: Spacing.lg, bottom: Spacing.sm, trailing: Spacing.lg))
  }
}

private struct PresetCard: View {
  let preset: ReaderPreset
  let selected: Bool
  let lang: Lang
  let systemScheme: ColorScheme
  let choose: () -> Void

  var body: some View {
    Button(action: choose) {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        PresetPreview(preset: preset, lang: lang, systemScheme: systemScheme)
          .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
          .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
              .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2.5 : 1)
          }
          .overlay(alignment: .topTrailing) {
            if selected {
              Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 18))
                .foregroundStyle(Palette.primaryForeground, Palette.primary)
                .padding(6)
            }
          }
        VStack(alignment: .leading, spacing: 2) {
          Text(preset.title(lang))
            .font(.inter(14, selected ? .semibold : .medium, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
          Text(preset.blurb(lang))
            .font(.inter(11.5, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityLabel(preset.title(lang) + ". " + preset.blurb(lang))
    .accessibilityAddTraits(selected ? AccessibilityTraits([.isSelected, .isButton]) : .isButton)
    .accessibilityIdentifier("settings-preset-\(preset.rawValue)")
  }
}

/// A miniature AI;DR row in the preset's own look: its paper, its type, its
/// accent, its image filter, and a card or a ruled row.
private struct PresetPreview: View {
  let preset: ReaderPreset
  let lang: Lang
  let systemScheme: ColorScheme

  var body: some View {
    let p = preset.apply(to: ReaderPrefs())
    let look = Palette.of(p)
    let scheme = p.appearance.colorScheme ?? systemScheme
    let topic = Topic.color(forCategory: "Models")
    VStack(alignment: .leading, spacing: 7) {
      HStack(spacing: 4) {
        Circle().fill(look.signal).frame(width: 5, height: 5)
        Text("AI;DR")
          .font(.system(size: 9.5, weight: .bold, design: .monospaced))
          .foregroundStyle(look.accent)
      }
      HStack(alignment: .top, spacing: 8) {
        VStack(alignment: .leading, spacing: 3) {
          Text(lang.pick("Model mở tăng 4,6% trên benchmark lập trình", "Open model climbs 4.6% on a coding benchmark"))
            .font(.system(size: 13, weight: .semibold, design: p.headFont.design))
            .foregroundStyle(look.foreground)
            .lineLimit(3)
          Text(lang.pick("Models · 2 giờ", "Models · 2h"))
            .font(.system(size: 9.5, weight: .regular, design: p.bodyFont.design))
            .foregroundStyle(look.mutedForeground)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        thumb(p, topic: topic)
      }
      .padding(8)
      .background {
        if p.cardSurfaces {
          let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
          ZStack {
            shape.fill(look.card)
            shape.fill(look.tint(topic))
          }
          .overlay { shape.strokeBorder(look.border, lineWidth: 0.5) }
        }
      }
      .overlay(alignment: .bottom) {
        if !p.cardSurfaces { Rectangle().fill(look.border).frame(height: 0.5) }
      }
    }
    .padding(Spacing.sm + 2)
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .frame(height: 112, alignment: .top)
    .background(look.background)
    .environment(\.colorScheme, scheme)
    .dynamicTypeSize(.large)
    .accessibilityHidden(true)
  }

  /// A placeholder picture: the topic gradient, then the look's image filter.
  @ViewBuilder private func thumb(_ p: ReaderPrefs, topic: TopicColor) -> some View {
    let shape = RoundedRectangle(cornerRadius: 6, style: .continuous)
    let color = topic.color
    let art = ZStack {
      LinearGradient(
        colors: [color.opacity(0.45), color.opacity(0.12)], startPoint: .topLeading, endPoint: .bottomTrailing)
      Image(systemName: TopicGlyph.symbol(forCategory: "Models"))
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(color)
    }
    .frame(width: 38, height: 38)
    .clipShape(shape)
    switch p.imageFilter {
    case .none: art
    case .grayscale: art.grayscale(1).contrast(1.12)
    case .dim: art.brightness(-0.16).saturation(0.8)
    }
  }
}
