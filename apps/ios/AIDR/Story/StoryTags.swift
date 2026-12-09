import AIDRKit
import SwiftUI

/// The story's tags as wrapping capsules, each in its own hue when the reader
/// highlights by topic.
struct StoryTags: View {
  let tags: [String]

  @Environment(AppState.self) private var appState

  var body: some View {
    FlowLayout(spacing: Spacing.sm) {
      ForEach(tags, id: \.self) { tag in
        Button {
          appState.searchRequest = SearchRequest(query: "#\(tag)")
        } label: {
          Text("#\(tag)")
            .font(.inter(13, .medium, relativeTo: .footnote))
            .foregroundStyle(Palette.topic(Topic.color(forTag: tag)))
            .padding(.horizontal, Spacing.md)
            .padding(.vertical, 6)
            .background(Palette.muted, in: Capsule())
            .contentShape(Capsule())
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
struct FlowLayout: Layout {
  var spacing: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let maxWidth = proposal.width ?? .infinity
    var x: CGFloat = 0
    var y: CGFloat = 0
    var rowHeight: CGFloat = 0
    var width: CGFloat = 0
    for subview in subviews {
      let size = subview.sizeThatFits(.unspecified)
      if x > 0, x + size.width > maxWidth {
        x = 0
        y += rowHeight + spacing
        rowHeight = 0
      }
      x += size.width + spacing
      rowHeight = max(rowHeight, size.height)
      width = max(width, x - spacing)
    }
    return CGSize(width: width, height: y + rowHeight)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    var x = bounds.minX
    var y = bounds.minY
    var rowHeight: CGFloat = 0
    for subview in subviews {
      let size = subview.sizeThatFits(.unspecified)
      if x > bounds.minX, x + size.width > bounds.maxX {
        x = bounds.minX
        y += rowHeight + spacing
        rowHeight = 0
      }
      subview.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(size))
      x += size.width + spacing
      rowHeight = max(rowHeight, size.height)
    }
  }
}
