import AIDRKit
import SwiftUI

/// A row of small copies of the story's videos and pictures under the gallery,
/// a video's marked with a play sign. The one
/// on screen is lit and ringed and kept in view; a tap on another goes
/// straight to it, as Photos does, without sliding past the ones between.
/// The row sits centered while it fits and scrolls once it does not.
struct GalleryFilmstrip: View {
  let media: [StoryMedia]
  let lang: Lang
  @Binding var index: Int

  /// The side of one copy, in points.
  static let side: CGFloat = 52
  /// The long side a copy is decoded at: three pixels a point, and a little over.
  static let pixels = 168
  private static let gap: CGFloat = 6

  var body: some View {
    GeometryReader { box in
      ScrollViewReader { proxy in
        ScrollView(.horizontal) {
          HStack(spacing: Self.gap) {
            ForEach(media.indices, id: \.self) { page in
              thumb(page)
            }
          }
          .padding(.horizontal, Spacing.lg)
          .frame(minWidth: box.size.width, minHeight: box.size.height)
        }
        .scrollIndicators(.hidden)
        .onAppear { proxy.scrollTo(index, anchor: .center) }
        .onChange(of: index) { _, page in
          withAnimation(Motion.quick) { proxy.scrollTo(page, anchor: .center) }
        }
      }
    }
    .frame(height: Self.side + Spacing.md)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(lang == .vi ? "Ảnh và video của tin" : "The story's pictures and videos")
    .accessibilityIdentifier("story-gallery-strip")
  }

  private func thumb(_ page: Int) -> some View {
    Button {
      guard page != index else { return }
      // An animated page change could stop between two pages.
      var jump = Transaction()
      jump.disablesAnimations = true
      withTransaction(jump) { index = page }
    } label: {
      GalleryThumb(url: media[page].still, video: media[page].isVideo, selected: page == index)
    }
    .buttonStyle(.plain)
    .id(page)
    .accessibilityLabel(media[page].label(page, of: media.count, lang: lang))
    .accessibilityAddTraits(page == index ? .isSelected : [])
    .accessibilityIdentifier("story-gallery-thumb-\(page)")
  }
}

/// One small copy, square-cropped: a faint tile while it loads or when it
/// cannot. The one on screen is full strength with a white ring.
private struct GalleryThumb: View {
  /// Nil for a video with no poster: the tile keeps its play sign alone.
  let url: URL?
  let video: Bool
  let selected: Bool

  @State private var picture: PipelineImage?

  /// The hero's copy stands in until the small one loads.
  private var shown: PipelineImage? {
    picture ?? url.flatMap { ImagePipeline.shared.cached($0, maxPixel: ImagePipeline.hero) }
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
    Color.white.opacity(0.1)
      .frame(width: GalleryFilmstrip.side, height: GalleryFilmstrip.side)
      .overlay {
        if let shown {
          Image(uiImage: shown.image)
            .resizable()
            .scaledToFill()
            .readerImageFilter()
        }
      }
      .clipShape(shape)
      .overlay {
        if video {
          Image(systemName: "play.fill")
            .font(.system(size: 15, weight: .bold))
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.6), radius: 3)
        }
      }
      .overlay { shape.strokeBorder(.white, lineWidth: selected ? 2 : 0) }
      .opacity(selected ? 1 : 0.55)
      .scaleEffect(selected ? 1 : 0.9)
      .animation(Motion.quick, value: selected)
      .contentShape(shape)
      .task(id: url) { await load() }
  }

  private func load() async {
    guard let url else { return }
    let pipeline = ImagePipeline.shared
    if let hit = pipeline.cached(url, maxPixel: GalleryFilmstrip.pixels) {
      picture = hit
      return
    }
    let loaded = await pipeline.load(url, maxPixel: GalleryFilmstrip.pixels)
    if Task.isCancelled { return }
    withAnimation(Motion.fade) { picture = loaded }
  }
}
