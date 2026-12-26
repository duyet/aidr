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
  /// A lead can leave the wide slot when the picture is much taller, so a chart is not a stamp between two smears.
  var adaptsToPicture = false
  /// The tallest a lead gets. A whole page pushed every other story off the first screen.
  private static let tallestLead: CGFloat = 4.0 / 3.0

  @State private var picture: PipelineImage?
  @State private var backdrop: UIImage?

  /// A tall lead fills its frame from the top edge. The whole picture is on the story.
  private func cropsTall(_ picture: PipelineImage?) -> Bool {
    guard adaptsToPicture, let picture, picture.aspect > 0, picture.aspect < Self.tallestLead else { return false }
    return PictureLayers.showsWhole(
      pictureAspect: picture.aspect, boxAspect: boxAspect, fillsUpTo: PictureLayers.defaultFillsUpTo)
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    let tall = cropsTall(picture)
    let aspect = tall ? Self.tallestLead : boxAspect
    Color.clear
      .aspectRatio(aspect, contentMode: .fit)
      .overlay {
        Group {
          if let picture, !picture.isBlank, tall {
            Color.clear
              .overlay(alignment: .top) { Image(uiImage: picture.image).resizable().scaledToFill() }
              .clipped()
          } else if let picture, !picture.isBlank {
            PictureLayers(picture: picture, boxAspect: aspect, blur: 0, backdrop: backdrop)
          } else {
            TopicPlaceholder(glyph: glyph, topic: topic)
          }
        }
        .readerImageFilter()
      }
      .animation(Motion.spring, value: aspect)
      .clipShape(shape)
      .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
      .task(id: url) { await load() }
      .accessibilityHidden(true)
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
    picture = loaded
    backdrop = small
  }

  private func needsBackdrop(_ picture: PipelineImage) -> Bool {
    !picture.isBlank && !cropsTall(picture)
      && PictureLayers.showsWhole(
        pictureAspect: picture.aspect, boxAspect: boxAspect,
        fillsUpTo: PictureLayers.defaultFillsUpTo)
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
      // A 48 px copy scaled up reads as a smear. A chart's spare edge is one flat color.
      let edge = feather ? nil : PictureEdgeFill.color(backdrop, pictureAspect: picture.aspect, boxAspect: boxAspect)
      ZStack {
        if let edge {
          Color(uiColor: edge)
        } else if feather {
          Palette.muted
        } else {
          Color.black
        }
        if edge == nil {
          Color.clear
            .overlay {
              if let backdrop {
                Image(uiImage: backdrop).resizable().interpolation(.high).scaledToFill()
              } else if blur > 0 {
                // Rasterize once. A live blur is refiltered on every scroll frame.
                image.scaledToFill().scaleEffect(1.15).blur(radius: blur).drawingGroup()
              }
            }
            .clipped()
          if !feather { Color.black.opacity(0.34) }
        }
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

/// The spare edge of a letterboxed picture. A tiny copy scaled to the frame reads as a smear.
enum PictureEdgeFill {
  static func color(_ image: UIImage?, pictureAspect: CGFloat, boxAspect: CGFloat) -> UIColor? {
    guard let image, let cg = image.cgImage, cg.width > 1, cg.height > 1 else { return nil }
    return sample(cg, barsOnTop: pictureAspect > boxAspect)
  }

  private static func sample(_ image: CGImage, barsOnTop: Bool) -> UIColor? {
    let side = 24
    let depth = 3
    var pixels = [UInt8](repeating: 0, count: side * side * 4)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
      guard
        let context = CGContext(
          data: buffer.baseAddress, width: side, height: side, bitsPerComponent: 8,
          bytesPerRow: side * 4, space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return false }
      context.interpolationQuality = .medium
      context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
      return true
    }
    guard drawn else { return nil }
    var red = 0, green = 0, blue = 0, count = 0
    for y in 0..<side {
      for x in 0..<side {
        let edge = barsOnTop ? (y < depth || y >= side - depth) : (x < depth || x >= side - depth)
        if !edge { continue }
        let index = (y * side + x) * 4
        red += Int(pixels[index])
        green += Int(pixels[index + 1])
        blue += Int(pixels[index + 2])
        count += 1
      }
    }
    guard count > 0 else { return nil }
    let scale = CGFloat(count * 255)
    return UIColor(red: CGFloat(red) / scale, green: CGFloat(green) / scale, blue: CGFloat(blue) / scale, alpha: 1)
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
