import AIDRKit
import SwiftUI

/// Selection stays on while the page is still, and off while a finger is down.
/// The text itself is built by the parent, so a drag does not run keyword highlighting again.
struct StorySelectableText: View {
  let scroll: StoryScroll
  let text: AttributedString

  var body: some View {
    // The two selectability types are not the same, so a ternary does not compile.
    if scroll.dragging {
      Text(text).textSelection(.disabled)
    } else {
      Text(text).textSelection(.enabled)
    }
  }
}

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
