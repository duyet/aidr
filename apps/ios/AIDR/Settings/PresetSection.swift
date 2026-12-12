import AIDRKit
import SwiftUI

struct PresetSection: View {
  @Bindable var store: ReaderPrefsStore
  let lang: Lang

  @Environment(\.colorScheme) private var scheme

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  private var edgeInset: CGFloat { Self.flushesToEdge ? Spacing.lg : 0 }

  private var headerInset: CGFloat { Self.flushesToEdge ? 20 : 0 }

  private static var flushesToEdge: Bool {
    if #available(iOS 26, *) { true } else { false }
  }

  var body: some View {
    if #available(iOS 26, *) {
      section.listSectionMargins(.horizontal, 0)
    } else {
      section
    }
  }

  private var section: some View {
    let current = store.prefs.preset
    return Section {
      ScrollViewReader { proxy in
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(alignment: .top, spacing: Spacing.md) {
            ForEach(ReaderPreset.allCases) { preset in
              PresetCard(preset: preset, selected: current == preset, lang: lang, systemScheme: scheme) {
                withAnimation(Motion.spring) { store.prefs = preset.apply(to: store.prefs) }
              }
              .id(preset.id)
            }
          }
          .padding(.vertical, Spacing.sm)
        }
        .contentMargins(.horizontal, Spacing.lg + edgeInset, for: .scrollContent)
        .scrollClipDisabled()
        .onAppear {
          if let current { proxy.scrollTo(current.id, anchor: .center) }
        }
      }
      .sensoryFeedback(.selection, trigger: current)
      .listRowInsets(EdgeInsets())
      .listRowSeparator(.hidden)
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
      .padding(.horizontal, headerInset)
    } footer: {
      SettingsFootnote(
        text: t(
          "Một phong cách đặt nhiều lựa chọn cùng lúc. Đổi từng mục trong Hiển thị và chữ, và Bố cục.",
          "A style sets several choices at once. Change each one in Display & text and Layout.")
      )
      .padding(.horizontal, headerInset)
    }
    .listRowBackground(Color.clear)
  }
}

private struct PresetCard: View {
  let preset: ReaderPreset
  let selected: Bool
  let lang: Lang
  let systemScheme: ColorScheme
  let choose: () -> Void

  private static let page = CGSize(width: 124, height: 104)
  private static let radius: CGFloat = Radius.picture
  private static let gap: CGFloat = 4

  var body: some View {
    let pageShape = RoundedRectangle(cornerRadius: Self.radius, style: .continuous)
    let ringShape = RoundedRectangle(cornerRadius: Self.radius + Self.gap, style: .continuous)
    Button(action: choose) {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        PresetPreview(preset: preset, lang: lang, systemScheme: systemScheme)
          .frame(width: Self.page.width, height: Self.page.height)
          .clipShape(pageShape)
          .overlay { pageShape.strokeBorder(Palette.border, lineWidth: 1) }
          .overlay(alignment: .topTrailing) {
            Image(systemName: "checkmark.circle.fill")
              .font(.system(size: 20, weight: .semibold))
              .foregroundStyle(Palette.primaryForeground, Palette.accent)
              .padding(6)
              .scaleEffect(selected ? 1 : 0.4)
              .opacity(selected ? 1 : 0)
          }
          .padding(Self.gap)
          .overlay {
            ringShape
              .strokeBorder(Palette.accent, lineWidth: 2.5)
              .opacity(selected ? 1 : 0)
          }
        Text(preset.title(lang))
          .font(.inter(14, selected ? .semibold : .medium, relativeTo: .subheadline))
          .foregroundStyle(selected ? Palette.foreground : Palette.mutedForeground)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .padding(.horizontal, Self.gap + 2)
      }
      .frame(width: Self.page.width + Self.gap * 2, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .animation(Motion.quick, value: selected)
    .accessibilityElement(children: .combine)
    .accessibilityLabel(preset.title(lang) + ". " + preset.blurb(lang))
    .accessibilityAddTraits(selected ? AccessibilityTraits([.isSelected, .isButton]) : .isButton)
    .accessibilityIdentifier("settings-preset-\(preset.rawValue)")
  }
}

private struct PresetPreview: View {
  let preset: ReaderPreset
  let lang: Lang
  let systemScheme: ColorScheme

  var body: some View {
    let p = preset.apply(to: ReaderPrefs())
    let look = Palette.of(p)
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 4) {
        Circle().fill(look.signal).frame(width: 6, height: 6)
        Text("AI;DR")
          .font(.system(size: 9, weight: .bold, design: .monospaced))
          .foregroundStyle(look.accent)
      }
      Spacer(minLength: 4)
      Text("Aa")
        .font(.system(size: 30, weight: .semibold, design: p.headFont.design))
        .foregroundStyle(look.foreground)
      Text(lang.pick("Model mở tăng 4,6% trên benchmark lập trình", "Open model climbs 4.6% on a coding benchmark"))
        .font(.system(size: 10, weight: .regular, design: p.bodyFont.design))
        .foregroundStyle(look.mutedForeground)
        .lineLimit(2)
        .fixedSize(horizontal: false, vertical: true)
    }
    .padding(10)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(look.background)
    .environment(\.colorScheme, p.appearance.colorScheme ?? systemScheme)
    .dynamicTypeSize(.large)
    .accessibilityHidden(true)
  }
}
