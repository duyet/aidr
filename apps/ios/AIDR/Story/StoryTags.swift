import AIDRKit
import SwiftUI

struct StoryTags: View {
  let tags: [String]

  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener
  @State private var logos = TagLogos.empty

  var body: some View {
    FlowLayout(spacing: Spacing.md, lineSpacing: 2) {
      ForEach(tags, id: \.self) { tag in
        Button {
          if let opener {
            opener.push(.search(query: "#\(tag)"))
          } else {
            appState.searchRequest = SearchRequest(query: "#\(tag)")
          }
        } label: {
          HStack(spacing: 5) {
            if let logo = logos.url(for: tag) { TagLogoMark(url: logo) }
            Text("#\(tag)")
              .font(.inter(15, .medium, relativeTo: .subheadline))
              .foregroundStyle(Palette.topic(Topic.color(forTag: tag)))
          }
          .padding(.vertical, 6)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("story-tag-\(tag)")
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-tags")
    .task { logos = await TagLogoStore.shared.logos() }
  }
}

/// An entity's logo before its tag: 16 pt on a white tile with a hairline, so a black mark reads at night.
/// The box is reserved while the image loads and stays empty if it fails. VoiceOver reads the tag text only.
struct TagLogoMark: View {
  let url: URL
  static let size: CGFloat = 16

  @State private var image: UIImage?

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 4, style: .continuous)
    Color.white
      .overlay {
        if let image {
          Image(uiImage: image).resizable().interpolation(.high).scaledToFit().padding(1.5)
        }
      }
      .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
      .frame(width: Self.size, height: Self.size)
      .clipShape(shape)
      .opacity(image == nil ? 0.35 : 1)
      .accessibilityHidden(true)
      .task(id: url) {
        if let hit = ImagePipeline.shared.cached(url, maxPixel: ImagePipeline.logo) {
          image = hit.image
          return
        }
        let loaded = await ImagePipeline.shared.load(url, maxPixel: ImagePipeline.logo)
        if Task.isCancelled { return }
        withAnimation(Motion.fade) { image = loaded?.image }
      }
  }
}

struct FlowLayout: Layout {
  var spacing: CGFloat = 8
  var lineSpacing: CGFloat? = nil

  private var rowGap: CGFloat { lineSpacing ?? spacing }

  /// Each item at its ideal size, or squeezed to `maxWidth` when it is wider than a row: a long label truncates instead of widening the layout.
  private func fitted(_ subviews: Subviews, maxWidth: CGFloat) -> [CGSize] {
    subviews.map { subview in
      let ideal = subview.sizeThatFits(.unspecified)
      guard ideal.width > maxWidth else { return ideal }
      let squeezed = subview.sizeThatFits(ProposedViewSize(width: maxWidth, height: nil))
      return CGSize(width: min(squeezed.width, maxWidth), height: squeezed.height)
    }
  }

  /// With no width proposed the items share one row; with a finite one the result is never wider than it.
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let maxWidth = proposal.width ?? .infinity
    let sizes = fitted(subviews, maxWidth: maxWidth)
    let rows = FlowRows.rows(for: sizes.map(\.width), maxWidth: maxWidth, spacing: spacing)
    let height = rows.reduce(CGFloat(0)) { total, row in total + (row.map { sizes[$0].height }.max() ?? 0) }
    let width = FlowRows.usedWidth(for: sizes.map(\.width), maxWidth: maxWidth, spacing: spacing)
    return CGSize(width: width, height: height + rowGap * CGFloat(max(rows.count - 1, 0)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let sizes = fitted(subviews, maxWidth: bounds.width)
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
