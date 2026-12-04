import AIDRKit
import SwiftUI

/// One scrolling row: "All" and a chip per category with a colored dot and the
/// count, a divider, then the trending tags that match today's stories. The
/// selected chip inverts, as on the web. A category and a tag filter together.
struct FilterChips: View {
  let chips: [TodayChip]
  let tags: [TodayChip]
  let total: Int
  @Binding var category: String?
  @Binding var tag: String?
  let lang: Lang

  var body: some View {
    ChipRow(trigger: [category, tag].compactMap { $0 }.joined(separator: "|")) {
      Chip(
        label: lang == .vi ? "Tất cả" : "All", count: total, dot: nil,
        isOn: category == nil
      ) { withAnimation(Motion.spring) { category = nil } }
      .accessibilityIdentifier("chip-all")
      ForEach(chips) { chip in
        let isOn = TodayStories.sameCategory(category, chip.name)
        Chip(
          label: Topic.label(chip.name, lang: lang), count: chip.count,
          dot: Palette.topic(Topic.color(forCategory: chip.name)), isOn: isOn
        ) { withAnimation(Motion.spring) { category = isOn ? nil : chip.name } }
        .accessibilityIdentifier("chip-\(chip.name)")
      }
      if !tags.isEmpty {
        HStack(spacing: Spacing.xs) {
          Rectangle().fill(Palette.border).frame(width: 1, height: 18)
          Image(systemName: "chart.line.uptrend.xyaxis")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Palette.mutedForeground)
            .accessibilityLabel(lang == .vi ? "Xu hướng" : "Trending")
        }
        .padding(.horizontal, Spacing.xs)
        ForEach(tags) { chip in
          let isOn = tag == chip.name
          Chip(
            label: "#" + chip.name, count: chip.count,
            dot: Palette.topic(Topic.color(forTag: chip.name)), isOn: isOn
          ) { withAnimation(Motion.spring) { tag = isOn ? nil : chip.name } }
          .accessibilityIdentifier("tag-\(chip.name)")
        }
      }
    }
  }
}

/// A horizontally scrolling row that fades out at whichever edge has more
/// chips behind it.
private struct ChipRow<Content: View>: View {
  let trigger: String
  @ViewBuilder let content: Content

  @State private var fadeLeading = false
  @State private var fadeTrailing = true

  var body: some View {
    ScrollView(.horizontal) {
      HStack(spacing: Spacing.sm) { content }
        .padding(.horizontal, Spacing.lg)
    }
    .scrollIndicators(.hidden)
    .onScrollGeometryChange(for: Bool.self, of: { $0.contentOffset.x > 4 }) { _, value in
      fadeLeading = value
    }
    .onScrollGeometryChange(
      for: Bool.self, of: { $0.contentSize.width - $0.containerSize.width - $0.contentOffset.x > 4 }
    ) { _, value in
      fadeTrailing = value
    }
    .mask(
      LinearGradient(
        stops: [
          .init(color: fadeLeading ? .clear : .black, location: 0),
          .init(color: .black, location: 0.06),
          .init(color: .black, location: 0.94),
          .init(color: fadeTrailing ? .clear : .black, location: 1),
        ],
        startPoint: .leading, endPoint: .trailing)
    )
    .sensoryFeedback(.selection, trigger: trigger)
  }
}

private struct Chip: View {
  let label: String
  let count: Int
  let dot: Color?
  let isOn: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if let dot {
          Circle().fill(dot).frame(width: 6, height: 6)
        }
        Text(label)
          .font(.inter(13, .medium, relativeTo: .footnote))
        Text(count, format: .number)
          .font(.inter(13, .regular, relativeTo: .footnote))
          .monospacedDigit()
          .foregroundStyle(isOn ? Palette.primaryForeground.opacity(0.7) : Palette.quietForeground)
      }
      .foregroundStyle(isOn ? Palette.primaryForeground : Palette.foreground)
      .padding(.horizontal, Spacing.md)
      .frame(minHeight: 30)
      .background(isOn ? Palette.primary : Palette.muted, in: Capsule())
      // 30pt pill, 40pt target.
      .padding(.vertical, 5)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(isOn ? .isSelected : [])
  }
}
