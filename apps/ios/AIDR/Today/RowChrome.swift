import AIDRKit
import SwiftUI

/// What a row sits on. A card is the topic wash. `flat` is a hairline only,
/// which is the Today list.
struct RowChrome: ViewModifier {
  let topic: TopicColor?
  var comfortable = false
  var flat = false

  @Environment(ReaderPrefsStore.self) private var prefsStore

  func body(content: Content) -> some View {
    if prefsStore.prefs.cardSurfaces && !flat {
      content
        .padding(.horizontal, comfortable ? 16 : 12)
        .padding(.vertical, comfortable ? 16 : 9)
        .background { RowBackground(topic: topic) }
        .padding(.horizontal, Spacing.lg)
        .padding(.vertical, comfortable ? 5 : 3)
    } else {
      content
        .padding(.vertical, comfortable ? 18 : 10)
        .padding(.horizontal, Spacing.lg)
        .overlay(alignment: .bottom) {
          Rectangle().fill(Palette.border).frame(height: 0.5).padding(.horizontal, Spacing.lg)
        }
    }
  }
}

/// Names and figures in a headline or a sentence take the keyword inks (one ink
/// per name, KeywordColor), so a name looks the same in every list. `muted`
/// steps a story already read back to the quiet ink.
enum KeywordInk {
  static func attributed(
    _ text: String, tags: [String], learned: [String], plain: Font, strong: Font, muted: Bool = false
  ) -> AttributedString {
    var out = AttributedString()
    for segment in Highlight.keywords(text, tags: tags, learned: learned) {
      var piece = AttributedString(segment.text)
      switch segment.kind {
      case .num:
        piece.swiftUI.font = strong
        piece.swiftUI.foregroundColor = muted ? Palette.mutedForeground : Palette.keywordNumber
      case .entity:
        piece.swiftUI.font = strong
        piece.swiftUI.foregroundColor = muted ? Palette.mutedForeground : Palette.keyword(segment.text)
      case nil:
        piece.swiftUI.font = plain
        piece.swiftUI.foregroundColor = muted ? Palette.mutedForeground : Palette.foreground
      }
      out += piece
    }
    return out
  }
}

/// The card: page paper, then the topic wash, then a hairline.
struct RowBackground: View {
  let topic: TopicColor?
  var radius: CGFloat = Radius.card

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    ZStack {
      shape.fill(Palette.card)
      shape.fill(Palette.tint(topic))
    }
    .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
  }
}

/// A row that dips a little under the finger.
struct PressableRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed && Motion.enabled ? 0.985 : 1)
      .animation(Motion.quick, value: configuration.isPressed)
  }
}
