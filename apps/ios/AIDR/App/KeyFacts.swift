import AIDRKit
import SwiftUI

/// A story's key figures: the number in the accent used for numbers, its label quiet under it.
/// Two across, four on a wide iPad, one at accessibility text sizes.
struct KeyFacts: View {
  let facts: [StoryCardText.Fact]
  var quiet: Color = Palette.mutedForeground

  @Environment(\.horizontalSizeClass) private var widthClass
  @Environment(\.dynamicTypeSize) private var typeSize

  static func across(_ widthClass: UserInterfaceSizeClass?, _ typeSize: DynamicTypeSize) -> Int {
    if typeSize.isAccessibilitySize { return 1 }
    return widthClass == .regular ? StoryCardText.maxFacts : 2
  }

  var body: some View {
    let across = Self.across(widthClass, typeSize)
    Grid(alignment: .topLeading, horizontalSpacing: Spacing.lg, verticalSpacing: Spacing.md) {
      ForEach(Array(stride(from: 0, to: facts.count, by: across)), id: \.self) { start in
        GridRow {
          ForEach(start..<min(start + across, facts.count), id: \.self) { index in
            cell(facts[index])
          }
        }
      }
    }
  }

  private func cell(_ fact: StoryCardText.Fact) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(fact.value)
        .font(.headline(18, .semibold, relativeTo: .headline))
        .monospacedDigit()
        .foregroundStyle(Palette.keywordNumber)
      Text(fact.label)
        .font(.inter(12.5, relativeTo: .footnote))
        .foregroundStyle(quiet)
    }
    .multilineTextAlignment(.leading)
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(fact.value) \(fact.label)")
  }
}
