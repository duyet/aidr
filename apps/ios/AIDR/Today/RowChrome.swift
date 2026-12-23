import AIDRKit
import SwiftUI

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

struct PressableRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed && Motion.enabled ? 0.985 : 1)
      .animation(Motion.quick, value: configuration.isPressed)
  }
}

/// A story row also has a long-press menu. Scaling a tall lead moves the picture
/// under the finger, and that press then counts as a tap and opens the story.
/// This style stays still and records when the finger went down.
struct MenuRowStyle: ButtonStyle {
  @Binding var began: Date?

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .onChange(of: configuration.isPressed) { _, pressed in
        if pressed {
          began = Date()
        } else {
          // A quick tap can open the row before this runs, so a start time left
          // here would make the next tap look like a long press and do nothing.
          // The tap of this same press still reads it: the clear waits a turn.
          Task { began = nil }
        }
      }
  }
}
