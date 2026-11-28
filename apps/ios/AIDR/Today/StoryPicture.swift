import AIDRKit
import SwiftUI

/// Where list thumbnails come from: the site's /api/thumb, on the same origin the feed uses.
enum ThumbSource {
  static let base = TodayStore.defaultClient().base
}

/// A story picture in a fixed box: rounded corners, a hairline border and a
/// soft shadow. A picture whose shape differs from the box is never cropped:
/// it sits whole over a blurred, darkened copy of itself, so a link card keeps
/// its text. A square-ish picture fills the box. While it loads, when it
/// fails, and when it is blank, a soft topic gradient with the topic glyph
/// stands in.
struct StoryPicture: View {
  let url: URL?
  /// Width over height of the box.
  let boxAspect: CGFloat
  var topic: TopicColor?
  var glyph = TopicGlyph.fallback
  var maxPixel = 420
  var radius: CGFloat = 10

  @State private var picture: PipelineImage?
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    Color.clear
      .aspectRatio(boxAspect, contentMode: .fit)
      .overlay {
        Group {
          if let picture, !picture.isBlank {
            PictureLayers(picture: picture, boxAspect: boxAspect)
          } else {
            TopicPlaceholder(topic: topic, glyph: glyph)
          }
        }
        .readerImageFilter()
      }
      .clipShape(shape)
      .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
      .shadow(color: .black.opacity(shadowOpacity), radius: 5, y: 2)
      .task(id: url) { await load() }
      .accessibilityHidden(true)
  }

  private var shadowOpacity: Double {
    guard ReaderStyle.current.animates else { return 0 }
    return scheme == .dark ? 0.32 : 0.10
  }

  private func load() async {
    guard let url else {
      picture = nil
      return
    }
    if let hit = ImagePipeline.shared.cached(url, maxPixel: maxPixel) {
      picture = hit
      return
    }
    let loaded = await ImagePipeline.shared.load(url, maxPixel: maxPixel)
    if Task.isCancelled { return }
    withAnimation(Motion.fade) { picture = loaded }
  }
}

/// The picture whole over a blurred copy, or filling the box when the shapes agree.
struct PictureLayers: View {
  let picture: PipelineImage
  let boxAspect: CGFloat
  var blur: CGFloat = 16

  var body: some View {
    let image = Image(uiImage: picture.image).resizable()
    if abs(log(picture.aspect / boxAspect)) > log(1.35) {
      ZStack {
        Color.black
        image.scaledToFill().scaleEffect(1.15).blur(radius: blur)
        Color.black.opacity(0.34)
        image.scaledToFit()
      }
    } else {
      image.scaledToFill()
    }
  }
}

/// A soft topic-colored gradient with the topic glyph.
struct TopicPlaceholder: View {
  let topic: TopicColor?
  let glyph: String
  var glyphSize: CGFloat = 22

  var body: some View {
    let color = (topic ?? Topic.neutral).color
    ZStack {
      Palette.muted
      LinearGradient(
        colors: [color.opacity(0.30), color.opacity(0.08)], startPoint: .topLeading,
        endPoint: .bottomTrailing)
      Image(systemName: glyph)
        .font(.system(size: glyphSize, weight: .medium))
        .foregroundStyle(color.opacity(0.85))
    }
  }
}
