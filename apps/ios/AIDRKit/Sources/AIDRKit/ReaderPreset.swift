import Foundation

public enum ReaderPreset: String, CaseIterable, Identifiable, Sendable {
  case ios
  case newspaper
  case eink
  case night

  public var id: String { rawValue }

  public func title(_ lang: Lang) -> String {
    switch self {
    case .ios: "iOS"
    case .newspaper: lang == .vi ? "Báo giấy" : "Newspaper"
    case .eink: "E-ink"
    case .night: lang == .vi ? "Đêm" : "Night"
    }
  }

  public func blurb(_ lang: Lang) -> String {
    switch self {
    case .ios: lang == .vi ? "Giao diện hệ thống, SF Pro, màu theo chủ đề" : "System look, SF Pro, topic colors"
    case .newspaper: lang == .vi ? "Giấy kem, chữ có chân, bố cục báo" : "Cream paper, serif type, newspaper layout"
    case .eink: lang == .vi ? "Đen trắng, không màu, không chuyển động" : "Black and white, no color, no motion"
    case .night: lang == .vi ? "Nền đen, chữ ấm, ảnh dịu" : "Black, warm text, dimmed images"
    }
  }

  public func apply(to prefs: ReaderPrefs) -> ReaderPrefs {
    var out = prefs
    switch self {
    case .ios:
      out.appearance = .system
      out.bodyFont = .sans
      out.headFont = .serif
      out.textSize = .system
      out.accent = .yellow
      out.highlight = .topic
      out.layout = .comfortable
    case .newspaper:
      out.appearance = .cream
      out.bodyFont = .serif
      out.headFont = .serif
      out.textSize = .system
      out.accent = .rose
      out.highlight = .one
      out.layout = .newspaper
    case .eink:
      out.appearance = .eink
      out.bodyFont = .sans
      out.headFont = .sans
      out.textSize = .xLarge
      out.accent = .yellow
      out.highlight = .none
      out.layout = .comfortable
    case .night:
      out.appearance = .night
      out.bodyFont = .sans
      out.headFont = .sans
      out.textSize = .system
      out.accent = .yellow
      out.highlight = .one
      out.layout = .comfortable
    }
    return out
  }

  public func matches(_ prefs: ReaderPrefs) -> Bool {
    let look = apply(to: prefs)
    return look.appearance == prefs.appearance && look.bodyFont == prefs.bodyFont
      && look.headFont == prefs.headFont && look.textSize == prefs.textSize
      && look.accent == prefs.accent && look.highlight == prefs.highlight
      && look.layout == prefs.layout
  }
}

public enum ReaderImageFilter: String, Sendable {
  case none, grayscale, dim
}

extension ReaderPrefs {
  public var preset: ReaderPreset? {
    ReaderPreset.allCases.first { $0.matches(self) }
  }

  public var imageFilter: ReaderImageFilter {
    switch appearance {
    case .eink: .grayscale
    case .night: .dim
    default: .none
    }
  }

  public var animates: Bool { appearance != .eink }

  public var tintedSurfaces: Bool { appearance != .eink }

  public var cardSurfaces: Bool { layout != .newspaper && appearance != .eink }

  public var effectiveHighlight: ReaderHighlight { appearance == .eink ? .none : highlight }
}
