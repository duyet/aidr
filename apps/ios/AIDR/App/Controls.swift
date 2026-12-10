import AIDRKit
import SwiftUI

// The three control styles (DESIGN.md §4, Components):
// 1. Glass, only for bars, sheets and buttons that float over content:
//    `aidrGlass` and `aidrGlassButton` (AidrCompat.swift).
// 2. The quiet capsule, for actions inside content: `QuietCapsule`.
// 3. The signal pill, one per screen, for its main action:
//    `aidrGlassButton(prominent: true)` tinted with `Palette.signal`.

/// The page ink at low opacity behind an action inside content, so it reads in
/// light and dark without a colour of its own. Paper, never glass.
struct QuietCapsule: View {
  /// The visible height; the tap area around it stays 44 pt.
  static let height: CGFloat = 34

  var body: some View {
    Capsule()
      .fill(Palette.foreground.opacity(0.06))
      .frame(height: Self.height)
  }
}

/// "[marks] 3 sources": up to three publisher marks, then the count. Opens the sources sheet.
struct SourcesCapsule: View {
  let marks: [SourceMark]
  let count: Int
  let lang: Lang
  let identifier: String
  let action: () -> Void

  /// "5 sources", "1 source", "5 nguồn".
  static func label(_ count: Int, lang: Lang) -> String {
    lang == .vi ? "\(count) nguồn" : "\(count) \(count == 1 ? "source" : "sources")"
  }

  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if marks.isEmpty {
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
    .buttonStyle(.plain)
    .accessibilityLabel(Self.label(count, lang: lang))
    .accessibilityIdentifier(identifier)
  }
}
