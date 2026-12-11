import AIDRKit
import SwiftUI
import UIKit

/// Where list thumbnails come from: the site's /api/thumb, on the same origin the feed uses.
enum ThumbSource {
  static let base = ContentClient.live.api.base
}

/// A story picture in a fixed box: rounded corners, a hairline border and a
/// soft shadow. A picture whose shape differs from the box is never cropped:
/// it sits whole over a small, darkened copy of itself scaled up, so a link
/// card keeps its text. A square-ish picture fills the box. While it loads, when it
/// fails, and when it is blank, a gray tile with the topic glyph stands in.
struct StoryPicture: View {
  let url: URL?
  /// Width over height of the box.
  let boxAspect: CGFloat
  var glyph = TopicGlyph.fallback
  var maxPixel = 420
  var radius: CGFloat = Radius.picture
  /// The topic's tint for the placeholder; nil keeps it gray.
  var topic: TopicColor?

  @State private var picture: PipelineImage?
  /// The ImagePipeline.backdrop copy, for a picture shown whole.
  @State private var backdrop: UIImage?
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    Color.clear
      .aspectRatio(boxAspect, contentMode: .fit)
      .overlay {
        Group {
          if let picture, !picture.isBlank {
            PictureLayers(picture: picture, boxAspect: boxAspect, blur: 0, backdrop: backdrop)
          } else {
            TopicPlaceholder(glyph: glyph, topic: topic)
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
      backdrop = nil
      return
    }
    let pipeline = ImagePipeline.shared
    if let hit = pipeline.cached(url, maxPixel: maxPixel) {
      picture = hit
      let needed = needsBackdrop(hit)
      backdrop = needed ? pipeline.cached(url, maxPixel: ImagePipeline.backdrop)?.image : nil
      if !needed || backdrop != nil { return }
    }
    let loaded = await pipeline.load(url, maxPixel: maxPixel)
    var small: UIImage?
    if let loaded, needsBackdrop(loaded) {
      small = await pipeline.load(url, maxPixel: ImagePipeline.backdrop)?.image
    }
    if Task.isCancelled { return }
    withAnimation(Motion.fade) {
      picture = loaded
      backdrop = small
    }
  }

  private func needsBackdrop(_ picture: PipelineImage) -> Bool {
    !picture.isBlank
      && PictureLayers.showsWhole(
        pictureAspect: picture.aspect, boxAspect: boxAspect, fillsUpTo: PictureLayers.defaultFillsUpTo)
  }
}

/// The picture whole over a blurred copy, or filling the box when the shapes
/// agree. Both fill layers are clipped to the box, so a tall picture never
/// spills over what sits below it.
struct PictureLayers: View {
  static let defaultFillsUpTo: CGFloat = 1.35

  let picture: PipelineImage
  let boxAspect: CGFloat
  /// Blur for the copy behind a whole picture when there is no `backdrop`.
  var blur: CGFloat = 16
  /// How far the shapes may differ before the picture shows whole.
  var fillsUpTo: CGFloat = PictureLayers.defaultFillsUpTo
  /// A small copy (ImagePipeline.backdrop) scaled up behind a whole picture.
  /// It needs no blur filter, which a scrolling list would pay every frame.
  var backdrop: UIImage? = nil
  /// Fades a whole picture's edges into the copy behind it, so no hard seam shows.
  var feather = false

  static func showsWhole(pictureAspect: CGFloat, boxAspect: CGFloat, fillsUpTo: CGFloat) -> Bool {
    abs(log(pictureAspect / boxAspect)) > log(fillsUpTo)
  }

  var body: some View {
    let image = Image(uiImage: picture.image).resizable()
    if Self.showsWhole(pictureAspect: picture.aspect, boxAspect: boxAspect, fillsUpTo: fillsUpTo) {
      ZStack {
        // A feathered picture (the Feed's card) sits on the page, not on black bands.
        if feather { Palette.muted } else { Color.black }
        Color.clear
          .overlay {
            if let backdrop {
              Image(uiImage: backdrop).resizable().interpolation(.high).scaledToFill()
            } else if blur > 0 {
              image.scaledToFill().scaleEffect(1.15).blur(radius: blur)
            }
          }
          .clipped()
        if !feather { Color.black.opacity(0.34) }
        if feather {
          image.scaledToFit().mask { edgeFade(wide: picture.aspect > boxAspect) }
        } else {
          image.scaledToFit()
        }
      }
    } else {
      Color.clear
        .overlay { image.scaledToFill() }
        .clipped()
    }
  }

  /// Opaque in the middle, clear at the two edges that meet the copy behind:
  /// top and bottom for a picture wider than its box, else left and right.
  private func edgeFade(wide: Bool) -> LinearGradient {
    LinearGradient(
      stops: [
        .init(color: .clear, location: 0), .init(color: .black, location: 0.1),
        .init(color: .black, location: 0.9), .init(color: .clear, location: 1),
      ],
      startPoint: wide ? .top : .leading, endPoint: wide ? .bottom : .trailing)
  }
}

/// A tile with the topic glyph: gray, or washed with the topic's tint and
/// glyph color when `topic` is given.
struct TopicPlaceholder: View {
  let glyph: String
  var glyphSize: CGFloat = 22
  var topic: TopicColor?

  var body: some View {
    ZStack {
      Palette.muted
      if let topic { Palette.topic(topic).opacity(0.14) }
      Image(systemName: glyph)
        .font(.system(size: glyphSize, weight: .medium))
        .foregroundStyle(topic.map { Palette.topic($0) } ?? Palette.mutedForeground)
    }
  }
}
