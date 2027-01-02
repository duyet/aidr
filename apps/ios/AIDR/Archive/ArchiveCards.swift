import AIDRKit
import SwiftUI
import UIKit

struct ArchiveImageFill: View {
  let url: URL?
  var category: String?
  var maxPixel = 720
  var glyphSize: CGFloat = 26
  var whole = false

  static let wholeFillsUpTo: CGFloat = 1.04

  @State private var picture: PipelineImage?
  @State private var backdrop: UIImage?

  var body: some View {
    Color.clear
      .overlay {
        if let picture, !picture.isBlank {
          if whole {
            GeometryReader { box in
              PictureLayers(
                picture: picture, boxAspect: box.size.width / max(box.size.height, 1), blur: 0,
                fillsUpTo: Self.wholeFillsUpTo, backdrop: backdrop)
            }
            .transition(.opacity)
          } else {
            Image(uiImage: picture.image)
              .resizable()
              .scaledToFill()
              .transition(.opacity)
          }
        } else {
          ArchivePlaceholder(category: category, glyphSize: glyphSize)
        }
      }
      .clipped()
      .readerImageFilter()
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
      backdrop = whole ? pipeline.cached(url, maxPixel: ImagePipeline.backdrop)?.image : nil
      if !whole || backdrop != nil { return }
    }
    let loaded = await pipeline.load(url, maxPixel: maxPixel)
    var small: UIImage?
    if whole, let loaded, !loaded.isBlank {
      small = await pipeline.load(url, maxPixel: ImagePipeline.backdrop)?.image
    }
    if Task.isCancelled { return }
    withAnimation(Motion.fade) {
      picture = loaded
      backdrop = small
    }
  }
}

struct ArchivePlaceholder: View {
  let category: String?
  var glyphSize: CGFloat = 26

  var body: some View {
    let color = Palette.topic(Topic.color(forCategory: category))
    ZStack {
      Palette.muted
      LinearGradient(
        colors: [color.opacity(0.26), color.opacity(0.06)], startPoint: .topLeading, endPoint: .bottomTrailing)
      Image(systemName: TopicGlyph.symbol(forCategory: category))
        .font(.system(size: glyphSize, weight: .medium))
        .foregroundStyle(color.opacity(0.7))
    }
  }
}

struct ArchiveTopicChip: View {
  let category: String
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    HStack(spacing: 5) {
      Circle()
        .fill(Palette.topic(Topic.color(forCategory: category)))
        .frame(width: 6, height: 6)
      Text(Topic.label(category, lang: lang))
    }
    .font(.inter(11, .semibold, relativeTo: .caption2))
    .foregroundStyle(Palette.foreground)
    .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
    .padding(.horizontal, 8)
    .padding(.vertical, 4)
    .background(Palette.background.opacity(0.9), in: Capsule())
  }
}

struct ArchiveStoryCard: View {
  enum Style { case hero, tile }

  let title: String
  var tags: [String] = []
  var category: String?
  var meta: String?
  var imageURL: URL?
  var blurb: String?
  var blurbLines: Int? = 3
  var titleLines = 4
  let style: Style
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize

  /// A tile's picture is a thumbnail. Accessibility text sizes drop it and the topic sits over the title.
  private var showsPicture: Bool { style == .hero || !typeSize.isAccessibilitySize }

  private var aspect: CGFloat { style == .hero ? 16.0 / 9.0 : 4.0 / 3.0 }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
    VStack(alignment: .leading, spacing: 0) {
      if showsPicture {
        Color.clear
          .aspectRatio(aspect, contentMode: .fit)
          .overlay {
            ArchiveImageFill(
              url: imageURL, category: category, maxPixel: style == .hero ? 900 : 480,
              glyphSize: style == .hero ? 30 : 22, whole: style == .hero)
          }
          .clipped()
          .layoutPriority(1)
          .overlay(alignment: .topLeading) {
            if let category {
              ArchiveTopicChip(category: category, lang: lang).padding(style == .hero ? 12 : 8)
            }
          }
      }
      VStack(alignment: .leading, spacing: style == .hero ? 8 : 6) {
        if !showsPicture, let category { ArchiveTopicChip(category: category, lang: lang).padding(.leading, -8) }
        ArchiveHeadline(text: title, tags: tags, size: style == .hero ? 20 : 15, weight: .semibold)
          .lineLimit(typeSize.isAccessibilitySize ? nil : titleLines)
          .minimumScaleFactor(0.9)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        if style == .hero, let blurb {
          Text(blurb)
            .font(.inter(15, relativeTo: .subheadline))
            .lineSpacing(3)
            .foregroundStyle(Palette.body)
            .lineLimit(typeSize.isAccessibilitySize ? nil : blurbLines)
            .multilineTextAlignment(.leading)
        }
        Spacer(minLength: 0)
        if let meta {
          Text(meta)
            .font(.inter(12, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            .multilineTextAlignment(.leading)
        }
      }
      .padding(style == .hero ? 14 : 10)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
    .background(Palette.card)
    .clipShape(shape)
    .overlay(shape.strokeBorder(Palette.border, lineWidth: 0.5))
    .contentShape(shape)
  }
}

struct ArchiveCardPairs<Entry, Card: View>: View {
  let items: [Entry]
  var columns = 2
  @ViewBuilder let card: (Entry) -> Card

  var body: some View {
    VStack(spacing: Spacing.md) {
      ForEach(Array(stride(from: 0, to: items.count, by: columns)), id: \.self) { index in
        HStack(alignment: .top, spacing: Spacing.md) {
          ForEach(index..<index + columns, id: \.self) { place in
            if place < items.count {
              card(items[place])
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            } else {
              Color.clear.frame(maxWidth: .infinity)
            }
          }
        }
        .fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}

enum ArchiveCardMeta {
  static func line(rank: Int?, host: String?) -> String? {
    let parts = [rank.map { String(format: "%02d", $0) }, SourceMarks.mark(host: host)?.name].compactMap { $0 }
    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }
}
