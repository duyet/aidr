import AIDRKit
import SwiftUI

/// A row of small copies of the story's pictures under the gallery. The one
/// on screen is lit and ringed and kept in view; a tap on another goes
/// straight to it, as Photos does, without sliding past the ones between.
/// The row sits centered while it fits and scrolls once it does not.
struct GalleryFilmstrip: View {
  let urls: [URL]
  /// The hero, which stands in for the first copy until it loads.
  let first: PipelineImage?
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
            ForEach(urls.indices, id: \.self) { page in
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
    .accessibilityLabel(lang == .vi ? "Các ảnh của tin" : "The story's pictures")
    .accessibilityIdentifier("story-gallery-strip")
  }

  private func thumb(_ page: Int) -> some View {
    Button {
      guard page != index else { return }
      // An animated page change could stop between two pictures.
      var jump = Transaction()
      jump.disablesAnimations = true
      withTransaction(jump) { index = page }
    } label: {
      GalleryThumb(url: urls[page], placeholder: page == 0 ? first : nil, selected: page == index)
    }
    .buttonStyle(.plain)
    .id(page)
    .accessibilityLabel(lang == .vi ? "Ảnh \(page + 1) trên \(urls.count)" : "Picture \(page + 1) of \(urls.count)")
    .accessibilityAddTraits(page == index ? .isSelected : [])
    .accessibilityIdentifier("story-gallery-thumb-\(page)")
  }
}

/// One small copy, square-cropped: a faint tile while it loads or when it
/// cannot. The one on screen is full strength with a white ring.
private struct GalleryThumb: View {
  let url: URL
  let placeholder: PipelineImage?
  let selected: Bool

  @State private var picture: PipelineImage?

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
    Color.white.opacity(0.1)
      .frame(width: GalleryFilmstrip.side, height: GalleryFilmstrip.side)
      .overlay {
        if let shown = picture ?? placeholder {
          Image(uiImage: shown.image)
            .resizable()
            .scaledToFill()
            .readerImageFilter()
        }
      }
      .clipShape(shape)
      .overlay { shape.strokeBorder(.white, lineWidth: selected ? 2 : 0) }
      .opacity(selected ? 1 : 0.55)
      .scaleEffect(selected ? 1 : 0.9)
      .animation(Motion.quick, value: selected)
      .contentShape(shape)
      .task(id: url) { await load() }
  }

  private func load() async {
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
