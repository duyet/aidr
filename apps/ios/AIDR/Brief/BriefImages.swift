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
  @ViewBuilder let content: (Image) -> Content
  @ViewBuilder let placeholder: () -> Placeholder
  @State private var image: UIImage?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ZStack {
      placeholder()
      if let image { content(Image(uiImage: image)).transition(.opacity) }
    }
    .task(id: urls) {
      for url in urls {
        if let loaded = await ImagePipeline.shared.load(url, maxPixel: maxPixel) {
          withAnimation(reduceMotion ? nil : .easeIn(duration: 0.25)) { image = loaded.image }
          return
        }
      }
    }
  }
}
