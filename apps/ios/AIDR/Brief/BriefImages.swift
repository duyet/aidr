import AIDRKit
import SwiftUI
import UIKit

struct BriefImage<Content: View, Placeholder: View>: View {
  let urls: [URL]
  let maxPixel: Int
  var replacesPlaceholder = false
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

struct BriefThumb: View {
  nonisolated static let side: CGFloat = 64

  let story: BriefStory
  var size: CGFloat = BriefThumb.side

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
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
    TopicPlaceholder(
      glyph: TopicGlyph.symbol(forCategory: story.row.category), glyphSize: size * 0.36,
      topic: story.row.topicColor)
  }
}
