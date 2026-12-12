import CoreTransferable
import SwiftUI
import UIKit
import UniformTypeIdentifiers

public struct ShareCardContent {
  public var topic: String?
  public var topicColor: TopicColor
  public var dateLine: String
  public var headline: String
  public var tags: [String]
  public var summary: String
  public var image: UIImage?
  public var custom: UIImage?

  public init(
    topic: String?, topicColor: TopicColor, dateLine: String, headline: String, tags: [String],
    summary: String, image: UIImage?, custom: UIImage? = nil
  ) {
    self.topic = topic
    self.topicColor = topicColor
    self.dateLine = dateLine
    self.headline = headline
    self.tags = tags
    self.summary = summary
    self.image = image
    self.custom = custom
  }
}

public struct ShareCardView: View {
  private let content: ShareCardContent
  private let style: ShareCardStyle
  private let annotations: ShareAnnotations

  public init(content: ShareCardContent, style: ShareCardStyle, annotations: ShareAnnotations = ShareAnnotations()) {
    self.content = content
    self.style = style
    self.annotations = annotations
  }

  private enum Ink {
    static let card = Color(hex: "#ffffff")
    static let foreground = Color(hex: "#1f1e1d")
    static let body = Color(hex: "#3d3d3a")
    static let muted = Color(hex: "#64635d")
    static let rule = Color(hex: "#1f1e1d1a")
    static let number = Color(hex: "#8f4300")
    static let entity = Color(hex: "#1d4ed8")
  }

  private static func inter(_ size: CGFloat, _ weight: InterFont) -> Font {
    .system(size: size, weight: weight.weight)
  }

  public var body: some View {
    let size = style.aspect.size
    ZStack {
      ShareCardBackdrop(background: style.background, image: content.image, custom: content.custom, size: size)
      card.padding(style.padding)
      ShareAnnotationsLayer(annotations: annotations, size: size)
    }
    .frame(width: size.width, height: size.height)
    .clipped()
    .environment(\.colorScheme, .light)
    .environment(\.dynamicTypeSize, .large)
  }

  private var card: some View {
    let aspect = style.aspect
    let hasImage = content.image != nil
    return VStack(alignment: .leading, spacing: 10) {
      metaLine
      Text(
        attributed(
          content.headline, size: aspect.headlineSize * style.headlineScale, base: .semibold, emphasis: .semibold))
        .tracking(-0.4)
        .lineSpacing(1)
        .lineLimit(aspect.headlineLines)
        .minimumScaleFactor(ShareCardAspect.headlineMinimumScale)
        .multilineTextAlignment(.leading)
        .layoutPriority(1)
      if let image = content.image { hero(image, maxHeight: heroHeight(image, aspect: aspect)) }
      if !content.summary.isEmpty { summaryBlock(lines: aspect.summaryLines + (hasImage ? 0 : 4)) }
      Spacer(minLength: 0)
      footer
    }
    .padding(18)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(Ink.card, in: RoundedRectangle(cornerRadius: style.cornerRadius, style: .continuous))
    .overlay(
      RoundedRectangle(cornerRadius: style.cornerRadius, style: .continuous).strokeBorder(Ink.rule, lineWidth: 0.5)
    )
    .shadow(color: .black.opacity(0.32 * style.shadow), radius: 26 * style.shadow, x: 0, y: 12 * style.shadow)
  }

  private var metaLine: some View {
    HStack(spacing: 6) {
      if content.topic != nil {
        Circle().fill(Color(hex: content.topicColor.light)).frame(width: 7, height: 7)
      }
      Text(([content.topic].compactMap { $0 } + [content.dateLine]).joined(separator: " · "))
        .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
        .tracking(0.8)
        .foregroundStyle(Ink.muted)
        .lineLimit(1)
    }
  }

  private func heroHeight(_ image: UIImage, aspect: ShareCardAspect) -> CGFloat {
    let inner = aspect.size.width - 2 * style.padding - 36
    let ratio = max(image.size.width / max(image.size.height, 1), 1.2)
    return min(aspect.imageMaxHeight, inner / ratio)
  }

  private func hero(_ image: UIImage, maxHeight: CGFloat) -> some View {
    Color.clear
      .frame(maxWidth: .infinity, minHeight: 56, maxHeight: maxHeight)
      .overlay {
        Image(uiImage: image).resizable().scaledToFill()
      }
      .clipShape(RoundedRectangle(cornerRadius: min(12, style.cornerRadius), style: .continuous))
  }

  private func summaryBlock(lines: Int) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 5) {
        Circle().fill(Color(hex: "#f5c518")).frame(width: 6, height: 6)
        Text("AI;DR")
          .font(.system(size: 10.5, weight: .bold, design: .monospaced))
          .tracking(1)
          .foregroundStyle(Ink.foreground)
      }
      Text(attributed(content.summary, size: 13.5 * style.summaryScale, base: .regular, emphasis: .semibold))
        .lineSpacing(3)
        .lineLimit(lines)
        .multilineTextAlignment(.leading)
    }
  }

  private var footer: some View {
    HStack(spacing: 7) {
      Text(";")
        .font(Self.inter(13, .bold))
        .foregroundStyle(Color(hex: "#0a0a0a"))
        .frame(width: 20, height: 20)
        .background(Color(hex: "#f5c518"), in: RoundedRectangle(cornerRadius: 4, style: .continuous))
      Text("AI;DR")
        .font(Self.inter(14, .semibold))
        .foregroundStyle(Ink.foreground)
      Spacer(minLength: 0)
      Text("aidr.today")
        .font(.system(size: 11, weight: .medium, design: .monospaced))
        .foregroundStyle(Ink.muted)
    }
  }

  private func attributed(_ text: String, size: CGFloat, base: InterFont, emphasis: InterFont) -> AttributedString {
    var out = AttributedString()
    for segment in Highlight.keywords(text, tags: content.tags) {
      var piece = AttributedString(segment.text)
      if segment.kind != nil {
        piece.swiftUI.font = Self.inter(size, emphasis)
        piece.swiftUI.foregroundColor = segment.kind == .num ? Ink.number : Ink.entity
      } else {
        piece.swiftUI.font = Self.inter(size, base)
        piece.swiftUI.foregroundColor = base == .regular ? Ink.body : Ink.foreground
      }
      out += piece
    }
    return out
  }
}

struct ShareAnnotationsLayer: View {
  let annotations: ShareAnnotations
  let size: CGSize

  var body: some View {
    ZStack {
      Canvas { context, canvasSize in
        for stroke in annotations.strokes {
          let lineWidth = max(CGFloat(stroke.width) * canvasSize.width, 1)
          let points = stroke.points.map { CGPoint(x: $0.x * canvasSize.width, y: $0.y * canvasSize.height) }
          guard let first = points.first else { continue }
          let color = Color(hex: stroke.color.hex)
          if points.count == 1 {
            let dot = CGRect(x: first.x - lineWidth / 2, y: first.y - lineWidth / 2, width: lineWidth, height: lineWidth)
            context.fill(Path(ellipseIn: dot), with: .color(color))
          } else {
            var path = Path()
            path.move(to: first)
            for point in points.dropFirst() { path.addLine(to: point) }
            context.stroke(
              path, with: .color(color), style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round))
          }
        }
      }
      ForEach(annotations.labels) { label in
        Text(label.text)
          .font(.system(size: label.fontSize(cardWidth: size.width), weight: .bold))
          .foregroundStyle(Color(hex: label.color.hex))
          .multilineTextAlignment(.center)
          .frame(maxWidth: size.width * 0.9)
          .shadow(color: (label.color == .black ? Color.white : Color.black).opacity(0.45), radius: 2, x: 0, y: 1)
          .position(x: label.center.x * size.width, y: label.center.y * size.height)
      }
    }
    .frame(width: size.width, height: size.height)
    .allowsHitTesting(false)
  }
}

struct ShareCardBackdrop: View {
  let background: ShareCardBackground
  let image: UIImage?
  let custom: UIImage?
  let size: CGSize

  var body: some View {
    switch background {
    case .photo(let id):
      photo(ShareCardPalette.photo(id).flatMap { UIImage(named: $0.asset) })
    case .custom:
      photo(custom ?? ShareCardPalette.photo(ShareCardPalette.photos[0].id).flatMap { UIImage(named: $0.asset) })
    case .blur:
      if let image {
        Image(uiImage: image)
          .resizable()
          .scaledToFill()
          .frame(width: size.width, height: size.height)
          .clipped()
          .blur(radius: 34, opaque: true)
          .saturation(1.25)
          .overlay(Color.black.opacity(0.10))
      } else {
        photo(UIImage(named: ShareCardPalette.photos[0].asset))
      }
    case .gradient(let index):
      ShareCardPalette.gradient(index)
    case .solid(let index):
      ShareCardPalette.solid(index)
    }
  }

  @ViewBuilder private func photo(_ image: UIImage?) -> some View {
    if let image {
      Image(uiImage: image)
        .resizable()
        .scaledToFill()
        .frame(width: size.width, height: size.height)
        .clipped()
        .overlay(Color.black.opacity(0.12))
    } else {
      ShareCardPalette.gradient(0)
    }
  }
}

@MainActor
public enum ShareCardRenderer {
  public static func render(
    _ content: ShareCardContent, style: ShareCardStyle, annotations: ShareAnnotations = ShareAnnotations()
  ) -> UIImage? {
    let renderer = ImageRenderer(content: ShareCardView(content: content, style: style, annotations: annotations))
    renderer.scale = ShareCardAspect.renderScale
    renderer.proposedSize = ProposedViewSize(style.aspect.size)
    renderer.isOpaque = true
    return renderer.uiImage
  }
}

public struct ShareCardImage: Transferable, Sendable {
  public let png: Data

  public init(png: Data) {
    self.png = png
  }

  public static var transferRepresentation: some TransferRepresentation {
    DataRepresentation(exportedContentType: .png) { $0.png }
  }
}
