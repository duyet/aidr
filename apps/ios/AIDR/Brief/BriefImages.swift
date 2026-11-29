import AIDRKit
import SwiftUI
import UIKit

/// The first of `urls` that loads, drawn by `content`; `placeholder` until then
/// and when none does. Pictures come from the shared ImagePipeline, decoded at
/// the size a page needs: a full-screen page never holds a full-size bitmap,
/// and the backdrop is a 48 pixel copy scaled up, which needs no blur filter
/// while the page scrolls (120 Hz). Bytes come through URLCache, so a page
/// seen once opens offline.
struct BriefImage<Content: View, Placeholder: View>: View {
  let urls: [URL]
  let maxPixel: Int
  /// Drop the placeholder once a picture shows, so a picture narrower than
  /// the placeholder has nothing behind it.
  var replacesPlaceholder = false
  /// Treat a flat near-black or near-white picture as no picture.
  var skipsBlank = false
  @ViewBuilder let content: (Image) -> Content
  @ViewBuilder let placeholder: () -> Placeholder
  @State private var image: UIImage?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ZStack {
      if !replacesPlaceholder || image == nil { placeholder() }
      if let image { content(Image(uiImage: image)).transition(.opacity) }
    }
    .task(id: urls) {
      for url in urls {
        if let loaded = await ImagePipeline.shared.load(url, maxPixel: maxPixel), !(skipsBlank && loaded.isBlank) {
          withAnimation(reduceMotion ? nil : .easeIn(duration: 0.25)) { image = loaded.image }
          return
        }
      }
    }
  }
}

/// A story's picture as a small rounded square: the site's /api/thumb, with
/// the publisher's own picture as the second choice (a bullet's picture can
/// belong to a story the thumbnail route does not know). A story with no
/// picture, or a blank one, gets a tile in its topic color with the topic's
/// first letter, never an empty box.
struct BriefThumb: View {
  let story: BriefStory
  var size: CGFloat = 64

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
    BriefImage(
      urls: urls, maxPixel: ImagePipeline.row, replacesPlaceholder: true, skipsBlank: true,
      content: { image in image.resizable().scaledToFill() },
      placeholder: { tile }
    )
    .frame(width: size, height: size)
    .readerImageFilter()
    .clipShape(shape)
    .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
    .accessibilityHidden(true)
  }

  private var urls: [URL] {
    var out: [URL] = []
    for url in [story.backdropURL(base: ThumbSource.base), story.imageURL].compactMap({ $0 })
    where !out.contains(url) {
      out.append(url)
    }
    return out
  }

  private var tile: some View {
    let color = (story.row.topicColor ?? Topic.neutral).color
    return ZStack {
      Palette.muted
      LinearGradient(
        colors: [color.opacity(0.32), color.opacity(0.10)], startPoint: .topLeading,
        endPoint: .bottomTrailing)
      if let letter = story.row.topic?.first {
        Text(String(letter).uppercased())
          .font(.headline(size * 0.42, .semibold, relativeTo: .title2))
          .foregroundStyle(color)
      } else {
        Image(systemName: TopicGlyph.fallback)
          .font(.system(size: size * 0.36, weight: .medium))
          .foregroundStyle(color)
      }
    }
  }
}
