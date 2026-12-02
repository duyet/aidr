import AIDRKit
import SwiftUI
import UIKit

/// The story's pictures full screen on black: fitted, pinch or double tap to
/// zoom, a sideways swipe to the next one, a drag down to put them away. Each
/// is decoded at full size; the first paints from the hero until it arrives.
struct StoryGallery: View {
  let urls: [URL]
  /// The hero as the page already shows it.
  let first: PipelineImage?
  let lang: Lang

  @State private var index = 0
  /// How far the reader drags the picture down to close it.
  @State private var drag: CGFloat = 0
  @State private var loaded: [URL: PipelineImage] = [:]
  @Environment(\.dismiss) private var dismiss

  /// The long side a picture is decoded at. ImageIO never scales one up.
  static let fullPixels = 3072
  /// A drag this far, or a flick, closes the gallery.
  private static let closeDistance: CGFloat = 140

  var body: some View {
    let fade = 1 - min(abs(drag) / 420, 1)
    ZStack {
      Color.black.opacity(fade).ignoresSafeArea()
      TabView(selection: $index) {
        ForEach(urls.indices, id: \.self) { page in
          GalleryPage(
            url: urls[page], placeholder: page == 0 ? first : nil, lang: lang,
            label: urls.count > 1
              ? (lang == .vi ? "Ảnh \(page + 1) trên \(urls.count)" : "Picture \(page + 1) of \(urls.count)")
              : (lang == .vi ? "Ảnh của tin" : "Story picture"),
            loaded: { loaded[urls[page]] = $0 },
            drag: { drag = $0 },
            release: release
          )
          .tag(page)
        }
      }
      .tabViewStyle(.page(indexDisplayMode: .never))
      .offset(y: drag)
      .ignoresSafeArea()
      chrome.opacity(drag == 0 ? 1 : 0)
    }
    .presentationBackground(.clear)
    .statusBarHidden()
    .environment(\.colorScheme, .dark)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-gallery")
  }

  private var current: PipelineImage? {
    guard urls.indices.contains(index) else { return nil }
    return loaded[urls[index]] ?? (index == 0 ? first : nil)
  }

  private var chrome: some View {
    HStack(spacing: Spacing.md) {
      Button { close(flyOut: false) } label: {
        Image(systemName: "xmark")
          .font(.system(size: 15, weight: .semibold))
          .frame(width: 44, height: 44)
          .aidrGlass(.regularInteractive, in: Circle())
      }
      .accessibilityLabel(lang == .vi ? "Đóng" : "Close")
      .accessibilityIdentifier("story-gallery-close")
      Spacer(minLength: 0)
      if urls.count > 1 {
        Text("\(index + 1) / \(urls.count)")
          .font(.inter(14, .semibold, relativeTo: .subheadline))
          .monospacedDigit()
          .padding(.horizontal, Spacing.md)
          .frame(minHeight: 32)
          .aidrGlass(.regular, in: Capsule())
          .accessibilityIdentifier("story-gallery-counter")
      }
      Spacer(minLength: 0)
      shareButton
    }
    .foregroundStyle(.white)
    .padding(.horizontal, Spacing.lg)
    .frame(maxHeight: .infinity, alignment: .top)
    .padding(.top, Spacing.sm)
  }

  /// Share or save the picture on screen, once it has loaded.
  @ViewBuilder private var shareButton: some View {
    if let current {
      let image = Image(uiImage: current.image)
      ShareLink(item: image, preview: SharePreview(lang == .vi ? "Ảnh" : "Picture", image: image)) {
        Image(systemName: "square.and.arrow.up")
          .font(.system(size: 15, weight: .semibold))
          .frame(width: 44, height: 44)
          .aidrGlass(.regularInteractive, in: Circle())
      }
      .accessibilityLabel(lang == .vi ? "Chia sẻ hoặc lưu ảnh" : "Share or save the picture")
      .accessibilityIdentifier("story-gallery-share")
    } else {
      Color.clear.frame(width: 44, height: 44)
    }
  }

  private func release(distance: CGFloat, velocity: CGFloat) {
    if distance > Self.closeDistance || velocity > 900 {
      close(flyOut: true)
    } else {
      withAnimation(Motion.spring) { drag = 0 }
    }
  }

  /// A drag down carries the picture off the bottom before the cover goes.
  private func close(flyOut: Bool) {
    var still = Transaction()
    still.disablesAnimations = true
    guard Motion.enabled else {
      withTransaction(still) { dismiss() }
      return
    }
    guard flyOut else {
      dismiss()
      return
    }
    withAnimation(.easeOut(duration: 0.2)) {
      drag = max(drag, 0) + 900
    } completion: {
      withTransaction(still) { dismiss() }
    }
  }
}

/// One picture: the full-size decode, the hero while it loads, or a note when
/// it cannot load.
private struct GalleryPage: View {
  let url: URL
  let placeholder: PipelineImage?
  let lang: Lang
  let label: String
  let loaded: (PipelineImage) -> Void
  let drag: (CGFloat) -> Void
  let release: (CGFloat, CGFloat) -> Void

  @State private var picture: PipelineImage?
  @State private var failed = false

  var body: some View {
    Group {
      if let shown = picture ?? placeholder {
        ZoomableImage(image: shown.image, label: label, drag: drag, release: release)
          .readerImageFilter()
      } else if failed {
        VStack(spacing: Spacing.sm) {
          Image(systemName: "photo").font(.system(size: 32))
          Text(lang == .vi ? "Không tải được ảnh" : "Couldn't load the picture")
            .font(.inter(14, relativeTo: .subheadline))
        }
        .foregroundStyle(.white.opacity(0.6))
      } else {
        ProgressView().tint(.white)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task(id: url) {
      let full = await ImagePipeline.shared.load(url, maxPixel: StoryGallery.fullPixels)
      if Task.isCancelled { return }
      if let full {
        picture = full
        loaded(full)
      } else {
        failed = true
      }
    }
  }
}

/// UIScrollView zooms with the system's own pinch, bounce and pan, which
/// SwiftUI has no match for on iPhone.
private struct ZoomableImage: UIViewRepresentable {
  let image: UIImage
  let label: String
  let drag: (CGFloat) -> Void
  let release: (CGFloat, CGFloat) -> Void

  func makeUIView(context: Context) -> ZoomView {
    let view = ZoomView()
    view.show(image)
    update(view)
    return view
  }

  func updateUIView(_ view: ZoomView, context: Context) {
    if view.imageView.image !== image { view.show(image) }
    update(view)
  }

  private func update(_ view: ZoomView) {
    view.imageView.accessibilityLabel = label
    view.onDrag = drag
    view.onRelease = release
  }
}

/// The picture fitted at zoom 1, centered at every zoom. A double tap zooms
/// in on the point tapped or back out. At zoom 1 a downward drag is the
/// close gesture, not a scroll.
final class ZoomView: UIScrollView, UIScrollViewDelegate {
  let imageView = UIImageView()
  var onDrag: (CGFloat) -> Void = { _ in }
  var onRelease: (CGFloat, CGFloat) -> Void = { _, _ in }

  private let closePan = UIPanGestureRecognizer()
  private var laidOutFor: CGSize = .zero

  override init(frame: CGRect) {
    super.init(frame: frame)
    delegate = self
    backgroundColor = .clear
    showsHorizontalScrollIndicator = false
    showsVerticalScrollIndicator = false
    contentInsetAdjustmentBehavior = .never
    decelerationRate = .fast
    imageView.contentMode = .scaleAspectFit
    imageView.isAccessibilityElement = true
    imageView.accessibilityTraits = .image
    imageView.accessibilityIdentifier = "story-gallery-image"
    addSubview(imageView)

    let doubleTap = UITapGestureRecognizer(target: self, action: #selector(doubleTapped(_:)))
    doubleTap.numberOfTapsRequired = 2
    addGestureRecognizer(doubleTap)
    closePan.addTarget(self, action: #selector(closePanned(_:)))
    addGestureRecognizer(closePan)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  private var isZoomed: Bool { zoomScale > minimumZoomScale + 0.01 }

  /// Shows `image`. The sharper decode of the same picture keeps the zoom.
  func show(_ image: UIImage) {
    let sameShape = imageView.image.map { abs(aspect($0) - aspect(image)) < 0.01 } ?? false
    imageView.image = image
    maximumZoomScale = zoomLimit()
    if !sameShape { laidOutFor = .zero }
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard bounds.size != laidOutFor, bounds.width > 0, bounds.height > 0, imageView.image != nil else { return }
    laidOutFor = bounds.size
    minimumZoomScale = 1
    zoomScale = 1
    imageView.frame = CGRect(origin: .zero, size: fitted())
    contentSize = imageView.frame.size
    maximumZoomScale = zoomLimit()
    center()
  }

  private func aspect(_ image: UIImage) -> CGFloat { image.size.width / max(image.size.height, 1) }

  /// The picture's size fitted inside the view.
  private func fitted() -> CGSize {
    guard let image = imageView.image, image.size.width > 0, image.size.height > 0 else { return bounds.size }
    let scale = min(bounds.width / image.size.width, bounds.height / image.size.height)
    return CGSize(width: image.size.width * scale, height: image.size.height * scale)
  }

  /// Zoom in until a picture pixel fills a screen point, and at least 3x.
  private func zoomLimit() -> CGFloat {
    guard let image = imageView.image, bounds.width > 0 else { return 3 }
    let native = image.size.width * image.scale / max(fitted().width * traitCollection.displayScale, 1)
    return max(3, native)
  }

  private func center() {
    let size = imageView.frame.size
    contentInset = UIEdgeInsets(
      top: max(0, (bounds.height - size.height) / 2), left: max(0, (bounds.width - size.width) / 2),
      bottom: 0, right: 0)
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView }

  func scrollViewDidZoom(_ scrollView: UIScrollView) { center() }

  @objc private func doubleTapped(_ tap: UITapGestureRecognizer) {
    let animated = Motion.enabled
    if isZoomed {
      setZoomScale(minimumZoomScale, animated: animated)
      return
    }
    let point = tap.location(in: imageView)
    let scale = min(maximumZoomScale, 2.5)
    let size = CGSize(width: bounds.width / scale, height: bounds.height / scale)
    zoom(
      to: CGRect(x: point.x - size.width / 2, y: point.y - size.height / 2, width: size.width, height: size.height),
      animated: animated)
  }

  @objc private func closePanned(_ pan: UIPanGestureRecognizer) {
    let distance = pan.translation(in: self).y
    switch pan.state {
    case .changed: onDrag(distance)
    case .ended: onRelease(distance, pan.velocity(in: self).y)
    case .cancelled, .failed: onRelease(0, 0)
    default: break
    }
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    if gestureRecognizer === closePan {
      // Only a mostly downward drag on the fitted picture closes; a sideways one pages.
      let velocity = closePan.velocity(in: self)
      return !isZoomed && velocity.y > abs(velocity.x)
    }
    if gestureRecognizer === panGestureRecognizer, !isZoomed {
      // Nothing to scroll at zoom 1: leave the drag to paging and closing.
      return false
    }
    return super.gestureRecognizerShouldBegin(gestureRecognizer)
  }
}
