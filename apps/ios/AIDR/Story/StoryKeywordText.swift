import AIDRKit
import SwiftUI

/// Text with its numbers and names picked out. Figures and names take the
/// same keyword inks as Today and the Feed (Palette.keywordNumber for figures,
/// Palette.keyword(_:) for names, one ink per name; both follow the reader's
/// highlight choice), so a word keeps its color from screen to screen. With highlights off they stay plain.
enum StoryKeywordText {
  /// `headline` uses the reader's headline font; the rest uses the body font.
  static func attributed(
    _ text: String, tags: [String], size: CGFloat, base: InterFont, ink: Color,
    style: Font.TextStyle, headline: Bool = false
  ) -> AttributedString {
    let mode = ReaderStyle.current.effectiveHighlight
    func font(_ weight: InterFont) -> Font {
      headline ? .headline(size, weight, relativeTo: style) : .inter(size, weight, relativeTo: style)
    }
    var out = AttributedString()
    for segment in Highlight.keywords(text, tags: tags) {
      var piece = AttributedString(segment.text)
      switch (segment.kind, mode) {
      case (nil, _), (_, .none):
        piece.swiftUI.font = font(base)
        piece.swiftUI.foregroundColor = ink
      case (.num?, _):
        piece.swiftUI.font = font(.semibold)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
      case (.entity?, _):
        piece.swiftUI.font = font(.semibold)
        piece.swiftUI.foregroundColor = Palette.keyword(segment.text)
      }
      out += piece
    }
    return out
  }
}
