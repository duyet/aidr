import AIDRKit
import SwiftUI

/// The story's tags as wrapping text links, each in its own hue when the reader
/// highlights by topic. No capsules: the colour is the whole affordance. The
/// rows sit close, like lines of text: each tag keeps a 32 pt tall tap area,
/// and the gap between rows is small, so the block does not read as a list.
struct StoryTags: View {
  let tags: [String]

  @Environment(AppState.self) private var appState

  var body: some View {
    FlowLayout(spacing: Spacing.md, lineSpacing: 2) {
      ForEach(tags, id: \.self) { tag in
        Button {
          appState.searchRequest = SearchRequest(query: "#\(tag)")
        } label: {
          Text("#\(tag)")
            .font(.inter(15, .medium, relativeTo: .subheadline))
            .foregroundStyle(Palette.topic(Topic.color(forTag: tag)))
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("story-tag-\(tag)")
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-tags")
  }
}

/// Lays children left to right and wraps to a new line when the row is full.
/// Measuring and placing share `FlowRows.rows`, so the height reported is the
/// height filled.
struct FlowLayout: Layout {
  var spacing: CGFloat = 8
  /// The gap between rows. Nil uses `spacing`.
  var lineSpacing: CGFloat? = nil

  private var rowGap: CGFloat { lineSpacing ?? spacing }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    let rows = FlowRows.rows(for: sizes.map(\.width), maxWidth: proposal.width ?? .infinity, spacing: spacing)
    var width: CGFloat = 0
    var height: CGFloat = 0
    for row in rows {
      width = max(width, row.map { sizes[$0].width }.reduce(0, +) + spacing * CGFloat(row.count - 1))
      height += row.map { sizes[$0].height }.max() ?? 0
    }
    return CGSize(width: width, height: height + rowGap * CGFloat(max(rows.count - 1, 0)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    var y = bounds.minY
    for row in FlowRows.rows(for: sizes.map(\.width), maxWidth: bounds.width, spacing: spacing) {
      var x = bounds.minX
      for index in row {
        subviews[index].place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(sizes[index]))
        x += sizes[index].width + spacing
      }
      y += (row.map { sizes[$0].height }.max() ?? 0) + rowGap
    }
  }
}
