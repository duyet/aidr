import AIDRKit
import SwiftUI

enum StoryKeywordText {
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
