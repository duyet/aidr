import CoreText
import SwiftUI
import UIKit

/// The height SwiftUI gives a `Text` in one of the app's fonts, without building the view.
/// A page that has to choose how much to show asks this, then builds only what it chose.
public struct TextRuler: @unchecked Sendable {
  /// A font never changes once made.
  private let font: UIFont
  private let scale: CGFloat

  /// The same font as `Font.inter`.
  public static func inter(
    _ size: CGFloat, _ weight: InterFont = .regular, relativeTo style: Font.TextStyle = .body, scale: CGFloat
  ) -> TextRuler {
    TextRuler(size: size, weight: weight, style: style, design: ReaderStyle.current.bodyFont, scale: scale)
  }

  /// The same font as `Font.headline`. `evenDigits` is the view's `monospacedDigit()`.
  public static func headline(
    _ size: CGFloat, _ weight: InterFont = .semibold, relativeTo style: Font.TextStyle = .headline,
    evenDigits: Bool = false, scale: CGFloat
  ) -> TextRuler {
    TextRuler(
      size: size, weight: weight, style: style, design: ReaderStyle.current.headFont, evenDigits: evenDigits,
      scale: scale)
  }

  private init(
    size: CGFloat, weight: InterFont, style: Font.TextStyle, design: ReaderFontFamily, evenDigits: Bool = false,
    scale: CGFloat
  ) {
    let points = Font.scaledSize(size, relativeTo: style)
    let plain = UIFont.systemFont(ofSize: points, weight: weight.uiWeight)
    var descriptor = plain.fontDescriptor.withDesign(design.uiDesign) ?? plain.fontDescriptor
    if evenDigits {
      descriptor = descriptor.addingAttributes([
        .featureSettings: [
          [UIFontDescriptor.FeatureKey.type: kNumberSpacingType, .selector: kMonospacedNumbersSelector]
        ]
      ])
    }
    font = UIFont(descriptor: descriptor, size: points)
    self.scale = scale
  }

  /// `lines` is the view's line limit. Nil has none.
  public func height(_ text: String, width: CGFloat, lines: Int? = nil) -> CGFloat {
    let whole = (text as NSString).boundingRect(
      with: CGSize(width: max(0, width), height: .greatestFiniteMagnitude),
      options: [.usesLineFragmentOrigin, .usesFontLeading], attributes: [.font: font], context: nil
    ).height
    let limit = lines.map { CGFloat($0) * line } ?? .infinity
    return (min(whole, limit) * scale).rounded(.up) / scale
  }

  /// One line, not rounded to a pixel.
  private var line: CGFloat { font.lineHeight + font.leading }
}

extension InterFont {
  fileprivate var uiWeight: UIFont.Weight {
    switch self {
    case .regular: .regular
    case .medium: .medium
    case .semibold: .semibold
    case .bold: .bold
    }
  }
}

extension ReaderFontFamily {
  fileprivate var uiDesign: UIFontDescriptor.SystemDesign {
    switch self {
    case .sans: .default
    case .serif: .serif
    case .rounded: .rounded
    }
  }
}
