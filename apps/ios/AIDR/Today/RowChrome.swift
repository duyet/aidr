import AIDRKit
import SwiftUI

/// What a Today row sits on. A card: topic wash, hairline border, comfortable
/// padding. Or, for the newspaper layout and E-ink, a plain ruled row.
struct RowChrome: ViewModifier {
  let topic: TopicColor?
  var comfortable = false

  @Environment(ReaderPrefsStore.self) private var prefsStore

  func body(content: Content) -> some View {
    if prefsStore.prefs.cardSurfaces {
      content
        .padding(comfortable ? 16 : 14)
        .background { RowBackground(topic: topic) }
        .padding(.horizontal, Spacing.lg)
        .padding(.vertical, 5)
    } else {
      content
        .padding(.vertical, comfortable ? 18 : 13)
        .padding(.horizontal, Spacing.lg)
        .overlay(alignment: .bottom) {
          Rectangle().fill(Palette.border).frame(height: 0.5).padding(.horizontal, Spacing.lg)
        }
    }
  }
}

/// The card: page paper, then the topic wash, then a hairline.
struct RowBackground: View {
  let topic: TopicColor?
  var radius: CGFloat = 18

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
