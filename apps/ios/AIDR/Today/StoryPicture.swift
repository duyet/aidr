import AIDRKit
import SwiftUI
import UIKit

enum ThumbSource {
  static let base = ContentClient.live.api.base
}

struct StoryPicture: View {
  let url: URL?
  let boxAspect: CGFloat
  var glyph = TopicGlyph.fallback
  var maxPixel = 420
  var radius: CGFloat = Radius.picture
  var topic: TopicColor?

  @State private var picture: PipelineImage?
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

struct PictureLayers: View {
  static let defaultFillsUpTo: CGFloat = 1.35

  let picture: PipelineImage
  let boxAspect: CGFloat
  var blur: CGFloat = 16
  var fillsUpTo: CGFloat = PictureLayers.defaultFillsUpTo
  var backdrop: UIImage? = nil
  var feather = false

  static func showsWhole(pictureAspect: CGFloat, boxAspect: CGFloat, fillsUpTo: CGFloat) -> Bool {
    abs(log(pictureAspect / boxAspect)) > log(fillsUpTo)
  }

  var body: some View {
    let image = Image(uiImage: picture.image).resizable()
    if Self.showsWhole(pictureAspect: picture.aspect, boxAspect: boxAspect, fillsUpTo: fillsUpTo) {
      ZStack {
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

  private func edgeFade(wide: Bool) -> LinearGradient {
    LinearGradient(
      stops: [
        .init(color: .clear, location: 0), .init(color: .black, location: 0.1),
        .init(color: .black, location: 0.9), .init(color: .clear, location: 1),
      ],
      startPoint: wide ? .top : .leading, endPoint: wide ? .bottom : .trailing)
  }
}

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
