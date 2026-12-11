import AIDRKit
import SwiftUI
import UIKit

/// Settings > Display & text. Each choice writes to the shared ReaderPrefsStore,
/// so the app behind the sheet changes at once.
struct DisplaySettingsScreen: View {
  @Bindable var store: ReaderPrefsStore

  private var lang: Lang { store.prefs.language.resolve() }

  var body: some View {
    Form {
      appearance
      text
      accent
      highlight
    }
    .modifier(SettingsPage(title: t("Hiển thị và chữ", "Display & text"), done: t("Xong", "Done")))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  // MARK: Appearance

  struct Look {
    let value: ReaderAppearance
    let vi: String
    let en: String
    let fill: Color
    let ink: Color
  }

  static let looks: [Look] = [
    Look(value: .system, vi: "Theo máy", en: "System", fill: Color(hex: "#ffffff"), ink: Color(hex: "#1f1e1d")),
    Look(value: .light, vi: "Sáng", en: "Light", fill: Color(hex: "#ffffff"), ink: Color(hex: "#1f1e1d")),
    Look(value: .cream, vi: "Kem", en: "Cream", fill: Color(hex: "#faf6ec"), ink: Color(hex: "#2b2620")),
    Look(value: .gray, vi: "Xám", en: "Gray", fill: Color(hex: "#e4e4df"), ink: Color(hex: "#1f1e1d")),
    Look(value: .dark, vi: "Tối", en: "Dark", fill: Color(hex: "#1f1e1d"), ink: Color(hex: "#f5f4ee")),
    Look(value: .black, vi: "Đen", en: "Black", fill: Color(hex: "#000000"), ink: Color(hex: "#f5f4ee")),
    Look(value: .eink, vi: "E-ink", en: "E-ink", fill: Color(hex: "#ffffff"), ink: Color(hex: "#000000")),
    Look(value: .night, vi: "Đêm", en: "Night", fill: Color(hex: "#000000"), ink: Color(hex: "#ecdfc8")),
  ]

  private var appearance: some View {
    Section {
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.md), count: 4), spacing: Spacing.lg) {
        ForEach(Self.looks, id: \.value) { look in
          let selected = store.prefs.appearance == look.value
          Button {
            store.prefs.appearance = look.value
          } label: {
            VStack(spacing: 6) {
              ZStack {
                if look.value == .system {
                  LinearGradient(
                    stops: [
                      .init(color: Color(hex: "#ffffff"), location: 0.5),
                      .init(color: Color(hex: "#1f1e1d"), location: 0.5),
                    ], startPoint: .topLeading, endPoint: .bottomTrailing)
                } else {
                  look.fill
                }
                Text("Aa")
                  .font(.inter(17, .semibold))
                  .foregroundStyle(look.value == .system ? Color(hex: "#8a8880") : look.ink)
              }
              .frame(height: 54)
              .clipShape(RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
              .overlay {
                RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
                  .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2.5 : 1)
              }
              Text(t(look.vi, look.en))
                .font(.inter(12.5, selected ? .semibold : .medium, relativeTo: .caption))
                .foregroundStyle(selected ? Palette.foreground : Palette.mutedForeground)
            }
          }
          .buttonStyle(.plain)
          .accessibilityLabel(t(look.vi, look.en))
          .accessibilityAddTraits(selected ? .isSelected : [])
          .accessibilityIdentifier("settings-appearance-\(look.value.rawValue)")
        }
      }
      .padding(.vertical, Spacing.xs)
    } header: {
      SettingsHeader(text: t("Giao diện", "Appearance"), lang: lang)
    } footer: {
      SettingsFootnote(text: t(
        "“Theo máy” theo chế độ sáng tối của iPhone. E-ink bỏ màu và chuyển động. Đêm làm dịu ảnh.",
        "System follows your iPhone's light and dark mode. E-ink removes color and motion. Night dims pictures."))
    }
    .listRowBackground(Palette.muted)
  }

  // MARK: Text

  private static let sizeNames: [ReaderTextSize: (vi: String, en: String)] = [
    .system: ("Theo máy", "System"), .small: ("Nhỏ", "Small"), .medium: ("Vừa", "Medium"),
    .large: ("Lớn", "Large"), .xLarge: ("Rất lớn", "Extra large"), .xxLarge: ("Cực lớn", "XX large"),
    .xxxLarge: ("Lớn nhất", "XXX large"),
  ]

  /// On follows the iPhone's text size. Off hands the size to the slider,
  /// starting from the step nearest the iPhone's own.
  private var matchesSystem: Binding<Bool> {
    Binding(
      get: { store.prefs.textSize == .system },
      set: {
        store.prefs.textSize = $0 ? .system : .nearest(to: UIApplication.shared.preferredContentSizeCategory)
      })
  }

  private var sizeIndex: Binding<Double> {
    let steps = ReaderTextSize.fixedSteps
    return Binding(
      get: { Double(steps.firstIndex(of: store.prefs.textSize) ?? 0) },
      set: { store.prefs.textSize = steps[min(max(Int($0.rounded()), 0), steps.count - 1)] })
  }

  private var text: some View {
    Section {
      // One row: the title and the current step, the iPhone switch at the
      // trailing edge, and the slider below it only while the switch is off.
      VStack(alignment: .leading, spacing: Spacing.sm) {
        HStack(spacing: Spacing.md) {
          VStack(alignment: .leading, spacing: 2) {
            Text(t("Cỡ chữ", "Text size"))
            let name = Self.sizeNames[store.prefs.textSize] ?? ("", "")
            Text(t(name.vi, name.en))
              .font(.inter(14, relativeTo: .callout))
              .foregroundStyle(Palette.mutedForeground)
          }
          Spacer(minLength: Spacing.sm)
          Toggle(isOn: matchesSystem) { Text(t("Theo iPhone", "Match iPhone")) }
            .fixedSize()
            .tint(Palette.accent)
            .accessibilityIdentifier("settings-text-system")
        }
        if store.prefs.textSize != .system {
          HStack(spacing: Spacing.md) {
            Text("A").font(.inter(13, .semibold, relativeTo: .caption)).foregroundStyle(Palette.mutedForeground)
            Slider(value: sizeIndex, in: 0...Double(ReaderTextSize.fixedSteps.count - 1), step: 1)
              .tint(Palette.accent)
              .accessibilityLabel(t("Cỡ chữ", "Text size"))
              .accessibilityIdentifier("settings-text-size")
            Text("A").font(.inter(24, .semibold, relativeTo: .title2)).foregroundStyle(Palette.mutedForeground)
          }
        }
      }
      fontPicker(t("Chữ nội dung", "Body font"), selection: $store.prefs.bodyFont, id: "settings-body-font")
      fontPicker(t("Chữ tiêu đề", "Headline font"), selection: $store.prefs.headFont, id: "settings-head-font")
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(t("Model mở tăng 4,6% trên benchmark lập trình sau bản cập nhật", "Open model climbs 4.6% on a coding benchmark after an update"))
          .font(.headline(20, .semibold, relativeTo: .title3))
          .foregroundStyle(Palette.foreground)
        Text(t("Điểm số tăng sau một đợt huấn luyện 2 triệu USD.", "Scores rose after a $2 million training run."))
          .font(.inter(15, relativeTo: .body))
          .foregroundStyle(Palette.body)
      }
      .padding(.vertical, Spacing.xs)
      .accessibilityIdentifier("settings-text-preview")
    } header: {
      SettingsHeader(text: t("Chữ", "Text"), lang: lang)
    } footer: {
      SettingsFootnote(text: t(
        "“Theo iPhone” dùng cỡ chữ đặt trong Cài đặt của iPhone, kể cả các cỡ trợ năng.",
        "Match iPhone uses the size set in iPhone Settings, including the accessibility sizes."))
    }
    .listRowBackground(Palette.muted)
  }

  private func fontPicker(_ title: String, selection: Binding<ReaderFontFamily>, id: String) -> some View {
    Picker(title, selection: selection) {
      Text("Sans").tag(ReaderFontFamily.sans)
      Text("Serif").tag(ReaderFontFamily.serif)
    }
    .pickerStyle(.menu)
    .accessibilityIdentifier(id)
  }

  // MARK: Accent

  /// Also the swatches of the first-launch setup.
  static let accents: [(value: ReaderAccent, vi: String, en: String, fill: String, ink: String)] = [
    (.yellow, "Vàng", "Yellow", "#f5c518", "#0a0a0a"),
    (.blue, "Xanh dương", "Blue", "#4c8dff", "#ffffff"),
    (.green, "Xanh lá", "Green", "#2bb673", "#04140c"),
    (.rose, "Hồng", "Rose", "#f0527a", "#ffffff"),
    (.violet, "Tím", "Violet", "#8b5cf6", "#ffffff"),
  ]

  private var accent: some View {
    Section {
      HStack {
        ForEach(Self.accents, id: \.value) { item in
          let selected = store.prefs.accent == item.value
          Button {
            store.prefs.accent = item.value
          } label: {
            Circle()
              .fill(Color(hex: item.fill))
              .frame(width: 40, height: 40)
              .overlay {
                if selected {
                  Image(systemName: "checkmark")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(Color(hex: item.ink))
                }
              }
              .overlay { Circle().strokeBorder(Palette.border, lineWidth: 1) }
              .padding(3)
              .overlay {
                if selected { Circle().strokeBorder(Color(hex: item.fill), lineWidth: 2) }
              }
          }
          .buttonStyle(.plain)
          .frame(maxWidth: .infinity)
          .accessibilityLabel(t(item.vi, item.en))
          .accessibilityAddTraits(selected ? .isSelected : [])
          .accessibilityIdentifier("settings-accent-\(item.value.rawValue)")
        }
      }
    } header: {
      SettingsHeader(text: t("Màu nhấn", "Accent"), lang: lang)
    } footer: {
      SettingsFootnote(text: t("Đổi màu dấu AI;DR, liên kết và phần tô sáng.", "Colors the AI;DR mark, links and highlights."))
    }
    .listRowBackground(Palette.muted)
  }

  // MARK: Highlight

  private var highlight: some View {
    Section {
      Picker(t("Tô sáng", "Highlight"), selection: $store.prefs.highlight) {
        Text(t("Theo chủ đề", "By topic")).tag(ReaderHighlight.topic)
        Text(t("Một màu", "One color")).tag(ReaderHighlight.one)
        Text(t("Tắt", "Off")).tag(ReaderHighlight.none)
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .accessibilityIdentifier("settings-highlight")
      highlightPreview
    } header: {
      SettingsHeader(text: t("Tô sáng", "Highlight"), lang: lang)
    } footer: {
      SettingsFootnote(text: highlightFootnote)
    }
    .listRowBackground(Palette.muted)
  }

  /// E-ink has no color, so it says that the choice has no effect there.
  private var highlightFootnote: String {
    if store.prefs.appearance == .eink {
      return t("E-ink không có màu nên phần tô sáng luôn tắt.", "E-ink has no color, so highlights stay off.")
    }
    return t(
      "Tô màu tên riêng và con số trong tiêu đề: màu riêng của từng chủ đề, màu nhấn cho tất cả, hoặc tắt.",
      "Colors names and numbers in a headline: each topic's own color, the accent for all, or none.")
  }

  /// A digest row's look: topic dot and label, then keywords in their colors.
  private var highlightPreview: some View {
    let sample = t("Model mở tăng 4,6% trên benchmark lập trình sau bản cập nhật", "Open model climbs 4.6% on a coding benchmark after an update")
    var out = AttributedString()
    var dot = AttributedString("● ")
    dot.swiftUI.font = .system(size: 8)
    dot.swiftUI.foregroundColor = Palette.topic(Topic.color(forTag: "benchmark"))
    dot.swiftUI.baselineOffset = 1.5
    var label = AttributedString("Benchmark  ")
    label.swiftUI.font = .inter(12, .medium)
    label.swiftUI.foregroundColor = Palette.mutedForeground
    out += dot + label
    for segment in Highlight.keywords(sample, tags: ["benchmark", "model"]) {
      var piece = AttributedString(segment.text)
      switch segment.kind {
      case .num:
        piece.swiftUI.font = .inter(15, .semibold)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
      case .entity:
        piece.swiftUI.font = .inter(15, .semibold)
        piece.swiftUI.foregroundColor = Palette.keyword(segment.text)
      case nil:
        piece.swiftUI.font = .inter(15)
        piece.swiftUI.foregroundColor = Palette.foreground
      }
      out += piece
    }
    return Text(out)
      .lineSpacing(2)
      .padding(.vertical, Spacing.xs)
      .accessibilityIdentifier("settings-highlight-preview")
  }
}
