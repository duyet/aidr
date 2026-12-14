import AIDRKit
import SwiftUI

struct StoryTags: View {
  let tags: [String]

  @Environment(AppState.self) private var appState
  @State private var logos = TagLogos.empty

  var body: some View {
    FlowLayout(spacing: Spacing.md, lineSpacing: 2) {
      ForEach(tags, id: \.self) { tag in
        Button {
          appState.searchRequest = SearchRequest(query: "#\(tag)")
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
