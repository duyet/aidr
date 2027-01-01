import AIDRKit
import SwiftUI
import UIKit

/// Style, text, colors and the story list on one page, with a story at the top that changes as you tap.
struct LookSettingsScreen: View {
  @Bindable var store: ReaderPrefsStore
  let model: SettingsModel
  @AppStorage(SettingsKey.feedStyle) private var feedStyleRaw = FeedStyle.automatic.rawValue

  private var lang: Lang { store.prefs.language.resolve() }

  var body: some View {
    Form {
      SettingsGroup { LookPreview(prefs: store.prefs, item: model.previewItem, lang: lang) }
      style
      reading
      stories
    }
    .modifier(SettingsPage(title: t("Giao diện", "Look"), done: t("Xong", "Done")))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  private var style: some View {
    SettingsGroup(footer: t(
      "Một phong cách đặt nhiều lựa chọn bên dưới cùng lúc.",
      "A style sets several of the choices below at once.")
    ) {
      VStack(alignment: .leading, spacing: 0) {
        HStack {
          Text(t("Phong cách", "Style"))
          Spacer()
          if store.prefs.preset == nil {
            valueText(t("Tùy chỉnh", "Custom")).accessibilityIdentifier("settings-preset-custom")
          }
        }
        .padding(.top, Spacing.xs)
        PresetCards(store: store, lang: lang)
      }
    }
  }

  // MARK: Text and color

  private var reading: some View {
    SettingsGroup(footer: readingNote) {
      appearance
      textSize
      SettingsChoice(title: t("Chữ tiêu đề", "Headline font")) {
        fontPicker(t("Chữ tiêu đề", "Headline font"), selection: $store.prefs.headFont, id: "settings-head-font")
      }
      SettingsChoice(title: t("Chữ nội dung", "Body font")) {
        fontPicker(t("Chữ nội dung", "Body font"), selection: $store.prefs.bodyFont, id: "settings-body-font")
      }
      accent
      SettingsChoice(title: t("Tô sáng", "Highlight")) {
        Picker(t("Tô sáng", "Highlight"), selection: $store.prefs.highlight) {
          Text(t("Theo chủ đề", "By topic")).tag(ReaderHighlight.topic)
          Text(t("Một màu", "One color")).tag(ReaderHighlight.one)
          Text(t("Tắt", "Off")).tag(ReaderHighlight.none)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .accessibilityIdentifier("settings-highlight")
      }
    }
  }

  private var readingNote: String {
    let base = t(
      "Nền “Theo máy” theo chế độ sáng tối của \(DeviceName.en). Cỡ chữ “Theo \(DeviceName.en)” dùng cỡ đặt trong Cài đặt của \(DeviceName.en), kể cả các cỡ trợ năng.",
      "The System background follows your \(DeviceName.en)'s light and dark mode. Match \(DeviceName.en) uses the text size set in \(DeviceName.en) Settings, including the accessibility sizes.")
    guard store.prefs.appearance == .eink else { return base }
    return base + t(" E-ink không có màu nên phần tô sáng luôn tắt.", " E-ink has no color, so highlights stay off.")
  }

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

  static func name(_ appearance: ReaderAppearance, in lang: Lang) -> String {
    looks.first { $0.value == appearance }.map { lang.pick($0.vi, $0.en) } ?? ""
  }

  private var appearance: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack {
        Text(t("Nền", "Background"))
        Spacer()
        valueText(Self.name(store.prefs.appearance, in: lang))
      }
      HStack(spacing: 6) {
        ForEach(Self.looks, id: \.value) { look in swatch(look) }
      }
    }
    .padding(.vertical, Spacing.xs)
  }

  private func swatch(_ look: Look) -> some View {
    let selected = store.prefs.appearance == look.value
    let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
    return Button {
      store.prefs.appearance = look.value
    } label: {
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
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(look.value == .system ? Color(hex: "#8a8880") : look.ink)
      }
      .frame(maxWidth: .infinity)
      .frame(height: 44)
      .clipShape(shape)
      .overlay {
        shape.strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2.5 : 1)
      }
    }
    .buttonStyle(.plain)
    .accessibilityLabel(t(look.vi, look.en))
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("settings-appearance-\(look.value.rawValue)")
  }

  private static let sizeNames: [ReaderTextSize: (vi: String, en: String)] = [
    .system: ("Theo máy", "System"), .small: ("Nhỏ", "Small"), .medium: ("Vừa", "Medium"),
    .large: ("Lớn", "Large"), .xLarge: ("Rất lớn", "Extra large"), .xxLarge: ("Cực lớn", "XX large"),
    .xxxLarge: ("Lớn nhất", "XXX large"),
  ]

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

  private var textSize: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: Spacing.sm) {
        Text(t("Cỡ chữ", "Text size"))
        if store.prefs.textSize != .system, let name = Self.sizeNames[store.prefs.textSize] {
          valueText(t(name.vi, name.en))
        }
        Spacer(minLength: Spacing.sm)
        Toggle(isOn: matchesSystem) {
          valueText(t("Theo \(DeviceName.en)", "Match \(DeviceName.en)"))
        }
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
  }

  private func fontPicker(_ title: String, selection: Binding<ReaderFontFamily>, id: String) -> some View {
    Picker(title, selection: selection) {
      Text("Serif").tag(ReaderFontFamily.serif)
      Text("Sans").tag(ReaderFontFamily.sans)
    }
    .pickerStyle(.segmented)
    .labelsHidden()
    .accessibilityIdentifier(id)
  }

  static let accents: [(value: ReaderAccent, vi: String, en: String, fill: String, ink: String)] = [
    (.yellow, "Vàng", "Yellow", "#f5c518", "#0a0a0a"),
    (.blue, "Xanh dương", "Blue", "#4c8dff", "#ffffff"),
    (.green, "Xanh lá", "Green", "#2bb673", "#04140c"),
    (.rose, "Hồng", "Rose", "#f0527a", "#ffffff"),
    (.violet, "Tím", "Violet", "#8b5cf6", "#ffffff"),
  ]

  private var accent: some View {
    SettingsChoice(title: t("Màu nhấn", "Accent")) {
      HStack(spacing: 0) {
        ForEach(Self.accents, id: \.value) { item in
          let selected = store.prefs.accent == item.value
          Button {
            store.prefs.accent = item.value
          } label: {
            Circle()
              .fill(Color(hex: item.fill))
              .frame(width: 24, height: 24)
              .overlay { Circle().strokeBorder(Palette.border, lineWidth: 1) }
              .padding(4)
              .overlay { if selected { Circle().strokeBorder(Palette.foreground, lineWidth: 2) } }
              .frame(width: 42, height: 40)
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityLabel(t(item.vi, item.en))
          .accessibilityAddTraits(selected ? .isSelected : [])
          .accessibilityIdentifier("settings-accent-\(item.value.rawValue)")
        }
      }
    }
  }

  // MARK: Story list

  static func name(_ layout: ReaderLayout, in lang: Lang) -> String {
    switch layout {
    case .compact: lang.pick("Gọn", "Compact")
    case .comfortable: lang.pick("Thoáng", "Comfortable")
    case .newspaper: lang.pick("Báo", "Newspaper")
    }
  }

  private var stories: some View {
    SettingsGroup(footer: t(
      "Gọn cho nhiều tin hơn trên một màn hình. Báo dùng dòng kẻ. Lưới xếp tin thành nhiều cột khi màn hình đủ rộng; Tự động dùng lưới trên iPad và danh sách trên iPhone. AI;DR là danh sách ngắn ở đầu tab Hôm nay. Tóm tắt rất ngắn là một câu, vừa là bản dài hơn trên trang tin. Hai ngôn ngữ hiện mỗi tin bằng cả tiếng Việt và tiếng Anh.",
      "Compact fits more stories on a screen. Newspaper draws ruled rows. Grid lays stories in columns when the screen is wide; Automatic uses a grid on iPad and a list on iPhone. The digest is the short list at the top of Today. A very short summary is one sentence, medium is the longer text on the story. Both languages shows each story in Vietnamese and English.")
    ) {
      SettingsChoice(title: t("Danh sách tin", "Story list")) {
        Picker(t("Danh sách tin", "Story list"), selection: $store.prefs.layout) {
          ForEach([ReaderLayout.compact, .comfortable, .newspaper], id: \.self) { layout in
            Text(Self.name(layout, in: lang)).tag(layout)
          }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .accessibilityIdentifier("settings-layout")
      }
      Picker(t("Bố cục tin", "Story layout"), selection: feedStyle) {
        Text(t("Tự động", "Automatic")).tag(FeedStyle.automatic)
        Text(t("Danh sách", "List")).tag(FeedStyle.list)
        Text(t("Lưới", "Grid")).tag(FeedStyle.grid)
      }
      .pickerStyle(.menu)
      .accessibilityIdentifier("settings-feed-style")
      Picker(t("Số tin trong AI;DR", "Stories in the digest"), selection: $store.prefs.digestCount) {
        ForEach(ReaderPrefs.digestCounts, id: \.self) { Text("\($0)").tag($0) }
      }
      .pickerStyle(.menu)
      .accessibilityIdentifier("settings-digest-count")
      HStack(spacing: Spacing.sm) {
        Text(t("Tóm tắt", "Summaries"))
        Spacer(minLength: Spacing.sm)
        Picker(t("Độ dài", "Length"), selection: $store.prefs.summaryLength) {
          Text(t("Rất ngắn", "Very short")).tag(ReaderSummaryLength.veryShort)
          Text(t("Ngắn", "Short")).tag(ReaderSummaryLength.short)
          Text(t("Vừa", "Medium")).tag(ReaderSummaryLength.medium)
        }
        .pickerStyle(.menu)
        .labelsHidden()
        .accessibilityIdentifier("settings-summary-length")
        Toggle(t("Tóm tắt", "Summaries"), isOn: $store.prefs.summaries)
          .labelsHidden()
          .tint(Palette.accent)
          .accessibilityIdentifier("settings-summaries")
      }
      Toggle(t("Hai ngôn ngữ", "Both languages"), isOn: $store.prefs.bilingual)
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-bilingual")
    }
  }

  private var feedStyle: Binding<FeedStyle> {
    Binding(
      get: { FeedStyle(rawValue: feedStyleRaw) ?? .automatic },
      set: { feedStyleRaw = $0.rawValue })
  }

  private func valueText(_ text: String) -> some View {
    Text(text)
      .font(.inter(14, relativeTo: .callout))
      .foregroundStyle(Palette.mutedForeground)
      .lineLimit(1)
  }
}

/// The top story of the saved edition in the reader's own choices, or a sample before the first download.
private struct LookPreview: View {
  let prefs: ReaderPrefs
  let item: Item?
  let lang: Lang

  var body: some View {
    let story = item.flatMap {
      TodayStories.visible([$0], lang: lang, bilingual: prefs.bilingual, length: prefs.summaryLength).first
    }
    let strong: InterFont = prefs.effectiveHighlight == .none ? .regular : .semibold
    VStack(alignment: .leading, spacing: prefs.layout == .compact ? 3 : 6) {
      Text(KeywordInk.attributed(
        story?.title ?? sampleTitle(lang), tags: story?.item.tags ?? ["benchmark", "model"], learned: [],
        plain: .headline(20, .regular, relativeTo: .title3), strong: .headline(20, strong, relativeTo: .title3)))
        .lineLimit(3)
      if let second = story?.secondTitle ?? (story == nil && prefs.bilingual ? sampleTitle(lang == .vi ? .en : .vi) : nil) {
        Text(second)
          .font(.inter(13.5, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(1)
      }
      if prefs.summaries, let summary = story == nil ? sampleSummary : story?.summary {
        Text(summary)
          .font(.inter(14, relativeTo: .callout))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(2)
      }
      if prefs.layout == .newspaper {
        Rectangle().fill(Palette.foreground).frame(height: 1).padding(.top, 2)
      }
    }
    .padding(.vertical, prefs.layout == .compact ? 0 : 6)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("settings-text-preview")
  }

  private func sampleTitle(_ lang: Lang) -> String {
    lang.pick(
      "Model mở tăng 4,6% trên benchmark lập trình sau bản cập nhật",
      "Open model climbs 4.6% on a coding benchmark after an update")
  }

  private var sampleSummary: String {
    lang.pick("Điểm số tăng sau một đợt huấn luyện 2 triệu USD.", "Scores rose after a $2 million training run.")
  }
}
