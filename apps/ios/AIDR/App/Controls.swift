import AIDRKit
import SwiftUI


struct QuietCapsule: View {
  static let height: CGFloat = 34

  var body: some View {
    Capsule()
      .fill(Palette.foreground.opacity(0.06))
      .frame(height: Self.height)
  }
}

struct QuietButtonStyle: ButtonStyle {
  var circle = false
  /// A tighter pill for a row of them: less padding, a shorter minimum height.
  var compact = false

  @Environment(\.isEnabled) private var isEnabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .foregroundStyle(Palette.foreground)
      .padding(.horizontal, circle ? 0 : (compact ? Spacing.sm : Spacing.md))
      .frame(minWidth: compact ? 0 : QuietCapsule.height, minHeight: compact ? 30 : QuietCapsule.height)
      .background {
        if circle {
          Circle().fill(Palette.foreground.opacity(0.06))
        } else {
          Capsule().fill(Palette.foreground.opacity(0.06))
        }
      }
      .frame(minWidth: 44, minHeight: 44)
      .contentShape(Rectangle())
      .opacity(isEnabled ? (configuration.isPressed ? 0.6 : 1) : 0.35)
  }
}

struct SourcesCapsule: View {
  let marks: [SourceMark]
  let count: Int
  let lang: Lang
  let identifier: String
  /// False for a tight row: the count alone, no marks and no list icon.
  var showsMarks = true
  let action: () -> Void

  @Environment(\.dynamicTypeSize) private var typeSize

  static func label(_ count: Int, lang: Lang) -> String {
    lang == .vi ? "\(count) nguồn" : "\(count) \(count == 1 ? "source" : "sources")"
  }

  var body: some View {
    Button(action: action) {
      if typeSize.isAccessibilitySize {
        // The marks and the fixed 34 pt capsule have no room here: the count alone, in a pill as tall as its text.
        Text(Self.label(count, lang: lang))
          .foregroundStyle(Palette.foreground)
          .padding(.horizontal, Spacing.lg)
          .frame(minHeight: 44)
          .background { Capsule().fill(Palette.foreground.opacity(0.06)) }
          .contentShape(Rectangle())
      } else {
        HStack(spacing: 6) {
          if !showsMarks {
            EmptyView()
          } else if marks.isEmpty {
            Image(systemName: "list.bullet").font(.system(size: 13, weight: .semibold))
          } else {
            SourceMarkStack(marks: marks)
          }
          Text(Self.label(count, lang: lang)).lineLimit(1)
        }
        .foregroundStyle(Palette.foreground)
        .padding(.horizontal, Spacing.md)
        .frame(minHeight: 44)
        .background { QuietCapsule() }
        .contentShape(Rectangle())
      }
    }
    .buttonStyle(.plain)
    .accessibilityLabel(Self.label(count, lang: lang))
    .accessibilityIdentifier(identifier)
  }
}
