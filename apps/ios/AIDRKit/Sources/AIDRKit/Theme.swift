import SwiftUI
import UIKit

/// Text weights. The app uses the iOS system font (SF Pro, or New York for
/// serif, SF Pro Rounded for rounded); the name is kept so call sites stay put.
public enum InterFont: CaseIterable, Sendable {
  case regular, medium, semibold, bold

  public var weight: Font.Weight {
    switch self {
    case .regular: .regular
    case .medium: .medium
    case .semibold: .semibold
    case .bold: .bold
    }
  }
}

extension ReaderFontFamily {
  public var design: Font.Design {
    switch self {
    case .sans: .default
    case .serif: .serif
    case .rounded: .rounded
    }
  }
}

extension ReaderTextSize {
  /// The fixed steps the slider walks, small to xxxLarge. "system" is the toggle.
  public static let fixedSteps: [ReaderTextSize] = allCases.filter { $0 != .system }

  /// The fixed step nearest the iPhone's own text size, so turning "match
  /// iPhone" off keeps the text where it is.
  public static func nearest(to category: UIContentSizeCategory) -> ReaderTextSize {
    switch category {
    case .extraSmall, .small: .small
    case .medium: .medium
    case .large: .large
    case .extraLarge: .xLarge
    case .extraExtraLarge: .xxLarge
    default: .xxxLarge  // extraExtraExtraLarge and the accessibility sizes
    }
  }

  /// nil follows the iPhone's Dynamic Type setting.
  var contentSizeCategory: UIContentSizeCategory? {
    switch self {
    case .system: nil
    case .small: .small
    case .medium: .medium
    case .large: .large
    case .xLarge: .extraLarge
    case .xxLarge: .extraExtraLarge
    case .xxxLarge: .extraExtraExtraLarge
    }
  }
}

extension Font.TextStyle {
  var uiTextStyle: UIFont.TextStyle {
    switch self {
    case .largeTitle: .largeTitle
    case .title: .title1
    case .title2: .title2
    case .title3: .title3
    case .headline: .headline
    case .subheadline: .subheadline
    case .callout: .callout
    case .footnote: .footnote
    case .caption: .caption1
    case .caption2: .caption2
    default: .body
    }
  }
}

extension Font {
  /// `size` at the reader's text size (or the system Dynamic Type setting),
  /// scaled the way Apple scales `style`. At the default size it is `size`.
  public static func scaledSize(_ size: CGFloat, relativeTo style: Font.TextStyle) -> CGFloat {
    let metrics = UIFontMetrics(forTextStyle: style.uiTextStyle)
    guard let category = ReaderStyle.current.textSize.contentSizeCategory else {
      return metrics.scaledValue(for: size)
    }
    return metrics.scaledValue(
      for: size, compatibleWith: UITraitCollection(preferredContentSizeCategory: category))
  }

  /// Body text in the system font, in the reader's body design.
  public static func inter(_ size: CGFloat, _ weight: InterFont = .regular, relativeTo style: Font.TextStyle = .body)
    -> Font
  {
    .system(
      size: scaledSize(size, relativeTo: style), weight: weight.weight,
      design: ReaderStyle.current.bodyFont.design)
  }

  /// Headlines in the system font, in the reader's headline design.
  public static func headline(
    _ size: CGFloat, _ weight: InterFont = .semibold, relativeTo style: Font.TextStyle = .headline
  ) -> Font {
    .system(
      size: scaledSize(size, relativeTo: style), weight: weight.weight,
      design: ReaderStyle.current.headFont.design)
  }

  /// The eyebrow and number face: the system mono, like the web's font-mono.
  public static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
    .system(size: size, weight: weight, design: .monospaced)
  }
}

extension Color {
  /// "#rrggbb" or "#rrggbbaa".
  public init(hex: String) {
    self.init(uiColor: UIColor(hex: hex))
  }

  /// A color that follows the light and dark appearance.
  public init(light: String, dark: String) {
    let l = UIColor(hex: light)
    let d = UIColor(hex: dark)
    self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? d : l })
  }
}

extension UIColor {
  convenience init(hex: String) {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    let value = UInt64(digits, radix: 16) ?? 0
    let hasAlpha = digits.count == 8
    let r = CGFloat((value >> (hasAlpha ? 24 : 16)) & 0xff) / 255
    let g = CGFloat((value >> (hasAlpha ? 16 : 8)) & 0xff) / 255
    let b = CGFloat((value >> (hasAlpha ? 8 : 0)) & 0xff) / 255
    let a = hasAlpha ? CGFloat(value & 0xff) / 255 : 1
    self.init(red: r, green: g, blue: b, alpha: a)
  }
}

extension TopicColor {
  public var color: Color { Color(light: light, dark: dark) }
}

/// Colors from packages/ui/tokens.css (light, then dark), adjusted by the
/// reader's appearance, accent and highlight (apps/web/src/styles.css
/// data-reader-bg, data-accent, data-highlight). `Palette.background` and the
/// rest read the reader's live prefs; `Palette.of(prefs)` gives the colors of
/// a look the reader has not picked, for the live style previews.
public struct PaletteLook {
  let p: ReaderPrefs

  public var background: Color {
    switch p.appearance {
    case .cream: Color(hex: "#faf6ec")
    case .gray: Color(hex: "#e4e4df")
    case .black, .night: Color(hex: "#000000")
    case .eink: Color(light: "#ffffff", dark: "#000000")
    case .system, .light, .dark: Color(light: "#ffffff", dark: "#1f1e1d")
    }
  }

  public var foreground: Color {
    switch p.appearance {
    case .cream: Color(hex: "#2b2620")
    case .eink: Color(light: "#0a0a0a", dark: "#fafafa")
    case .night: Color(hex: "#ecdfc8")
    default: Color(light: "#1f1e1d", dark: "#f5f4ee")
    }
  }

  public var body: Color {
    switch p.appearance {
    case .cream: Color(hex: "#3b352c")
    case .eink: Color(light: "#1a1a1a", dark: "#ececec")
    case .night: Color(hex: "#cfc3ad")
    default: Color(light: "#3d3d3a", dark: "#d6d4cc")
    }
  }

  public var card: Color {
    switch p.appearance {
    case .cream: Color(hex: "#fffcf3")
    case .black: Color(hex: "#0b0b0b")
    case .night: Color(hex: "#0d0b08")
    case .eink: Color(light: "#ffffff", dark: "#000000")
    default: Color(light: "#ffffff", dark: "#262624")
    }
  }

  public var muted: Color {
    switch p.appearance {
    case .cream: Color(hex: "#f0e9d8")
    case .black: Color(hex: "#151515")
    case .night: Color(hex: "#17130e")
    case .eink: Color(light: "#f0f0f0", dark: "#161616")
    default: Color(light: "#f5f5f3", dark: "#30302e")
    }
  }

  public var mutedForeground: Color {
    switch p.appearance {
    case .cream: Color(hex: "#6b6254")
    case .eink: Color(light: "#3a3a3a", dark: "#c6c6c6")
    case .night: Color(hex: "#a99b88")
    default: Color(light: "#64635d", dark: "#a19f96")
    }
  }

  public var quietForeground: Color {
    switch p.appearance {
    case .cream: Color(hex: "#6e6557")
    case .eink: Color(light: "#3a3a3a", dark: "#c6c6c6")
    case .night: Color(hex: "#9a8d7b")
    default: Color(light: "#66655f", dark: "#9c9a92")
    }
  }

  public var border: Color {
    switch p.appearance {
    case .cream: Color(hex: "#2b26201f")
    case .eink: Color(light: "#00000066", dark: "#ffffff66")
    default: Color(light: "#1f1e1d1a", dark: "#ffffff1a")
    }
  }

  public var accent: Color {
    if p.appearance == .eink { return Color(light: "#000000", dark: "#ffffff") }
    return switch p.accent {
    case .yellow: Color(light: "#8f4300", dark: "#f5c518")
    case .blue: Color(light: "#1d4ed8", dark: "#8db4ff")
    case .green: Color(light: "#0e7044", dark: "#5bd39a")
    case .rose: Color(light: "#b0264a", dark: "#ff8da8")
    case .violet: Color(light: "#6a3fd0", dark: "#bba2ff")
    }
  }

  public var primary: Color {
    switch p.appearance {
    case .cream: Color(hex: "#2b2620")
    case .eink: Color(light: "#000000", dark: "#ffffff")
    case .night: Color(hex: "#ecdfc8")
    default: Color(light: "#1f1e1d", dark: "#f5f4ee")
    }
  }

  public var primaryForeground: Color {
    switch p.appearance {
    case .cream: Color(hex: "#faf6ec")
    case .eink: Color(light: "#ffffff", dark: "#000000")
    case .night: Color(hex: "#14110d")
    default: Color(light: "#ffffff", dark: "#1f1e1d")
    }
  }

  /// The yellow signal: logo mark and the AI;DR dot. Never text on light.
  public var signal: Color {
    if p.appearance == .eink { return Color(light: "#000000", dark: "#ffffff") }
    return switch p.accent {
    case .yellow: Color(hex: "#f5c518")
    case .blue: Color(hex: "#4c8dff")
    case .green: Color(hex: "#2bb673")
    case .rose: Color(hex: "#f0527a")
    case .violet: Color(hex: "#8b5cf6")
    }
  }

  /// The tile behind an organization's two letters (`ProviderMonogram.tone`).
  /// Dark enough for white letters in every look; E-ink has no colour.
  public func monogram(_ tone: Int) -> Color {
    if p.appearance == .eink { return Color(light: "#000000", dark: "#ffffff") }
    let tones = ["#115e59", "#3730a3", "#5b21b6", "#9f1239", "#9a3412", "#065f46", "#075985", "#44403c"]
    return Color(hex: tones[((tone % tones.count) + tones.count) % tones.count])
  }

  public var monogramInk: Color {
    p.appearance == .eink ? Color(light: "#ffffff", dark: "#000000") : Color(hex: "#ffffff")
  }

  public var signalInk: Color {
    if p.appearance == .eink { return Color(light: "#ffffff", dark: "#000000") }
    return switch p.accent {
    case .yellow: Color(hex: "#0a0a0a")
    case .green: Color(hex: "#04140c")
    case .blue, .rose, .violet: Color(hex: "#ffffff")
    }
  }

  /// Keyword highlights: numbers and money. "one" uses the accent for every
  /// keyword; "none" leaves keywords in the text color.
  public var keywordNumber: Color {
    switch p.effectiveHighlight {
    case .topic: Color(light: "#8f4300", dark: "#f5c518")
    case .one: accent
    case .none: foreground
    }
  }

  /// Keyword highlights: companies, products, people. Each keyword has its
  /// own ink (KeywordColor), the same on every screen.
  public func keyword(_ text: String) -> Color {
    switch p.effectiveHighlight {
    case .topic: KeywordColor.color(for: text).color
    case .one: accent
    case .none: foreground
    }
  }

  /// A topic's dot or label color under the reader's highlight choice.
  public func topic(_ color: TopicColor) -> Color {
    switch p.effectiveHighlight {
    case .topic: color.color
    case .one: accent
    case .none: mutedForeground
    }
  }

  /// The wash a row sits on: its topic ink at a low opacity, a soft glow in
  /// dark mode. Clear without a topic, and in E-ink, which has no tint.
  public func tint(_ topic: TopicColor?) -> Color {
    guard p.tintedSurfaces, let topic else { return .clear }
    let light = UIColor(hex: topic.light).withAlphaComponent(0.075)
    let dark = UIColor(hex: topic.dark).withAlphaComponent(p.appearance == .night ? 0.10 : 0.13)
    return Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
  }
}

public enum Palette {
  private static var look: PaletteLook { PaletteLook(p: ReaderStyle.current) }

  /// The colors of `prefs`, whatever the reader has picked.
  public static func of(_ prefs: ReaderPrefs) -> PaletteLook { PaletteLook(p: prefs) }

  public static var background: Color { look.background }
  public static var foreground: Color { look.foreground }
  public static var body: Color { look.body }
  public static var card: Color { look.card }
  public static var muted: Color { look.muted }
  public static var mutedForeground: Color { look.mutedForeground }
  public static var quietForeground: Color { look.quietForeground }
  public static var border: Color { look.border }
  public static var accent: Color { look.accent }
  public static var primary: Color { look.primary }
  public static var primaryForeground: Color { look.primaryForeground }
  /// The yellow signal: logo mark and the AI;DR dot. Never text on light.
  public static var signal: Color { look.signal }
  public static var signalInk: Color { look.signalInk }
  public static func monogram(_ tone: Int) -> Color { look.monogram(tone) }
  public static var monogramInk: Color { look.monogramInk }
  public static var keywordNumber: Color { look.keywordNumber }
  public static func keyword(_ text: String) -> Color { look.keyword(text) }

  /// A topic's dot or label color under the reader's highlight choice.
  public static func topic(_ color: TopicColor) -> Color { look.topic(color) }

  /// The wash a row sits on: its topic ink at a low opacity, a soft glow in
  /// dark mode. Clear without a topic, and in E-ink, which has no tint.
  public static func tint(_ topic: TopicColor?) -> Color { look.tint(topic) }
}

/// Corner radii: three values and the capsule, nothing else (DESIGN.md §4,
/// Components). Shadow and blur radii are not corner radii.
public enum Radius {
  /// Source marks, the logo mark and other small tiles.
  public static let mark: CGFloat = 4
  /// Pictures, thumbnails and small tiles such as calendar cells and fields.
  public static let picture: CGFloat = 12
  /// Cards, panels and banners the app draws.
  public static let card: CGFloat = 20
}

/// Spacing on the 4pt grid (apps/web/DESIGN.md).
public enum Spacing {
  public static let xs: CGFloat = 4
  public static let sm: CGFloat = 8
  public static let md: CGFloat = 12
  public static let lg: CGFloat = 16
  public static let xl: CGFloat = 24
  public static let xxl: CGFloat = 32
}
