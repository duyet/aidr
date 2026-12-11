import AIDRKit
import SwiftUI
import UIKit

/// The story's videos and pictures full screen on black, one per page, with a
/// sideways swipe between them and a drag down to put them away. A picture is
/// fitted, pinch or double tap zooms, and a single tap hides the buttons and
/// the strip of small copies under them, or brings them back. A video plays in
/// its page and stops when the reader leaves it. Each picture is decoded at
/// full size; the hero's copy paints until it arrives.
struct StoryGallery: View {
  let media: [StoryMedia]
  let lang: Lang
  /// The story page's namespace, shared with its hero, for the zoom in and out.
  var transition: Namespace.ID? = nil

  /// `start`: the page the hero showed, which the viewer opens on.
  init(media: [StoryMedia], start: Int = 0, lang: Lang, transition: Namespace.ID? = nil) {
    self.media = media
    self.lang = lang
    self.transition = transition
    _index = State(initialValue: media.indices.contains(start) ? start : 0)
  }

  @State private var index: Int
  /// How far the reader drags the picture down to close it.
  @State private var drag: CGFloat = 0
  @State private var loaded: [URL: PipelineImage] = [:]
  /// The reader tapped the buttons and the strip away.
  @State private var chromeHidden = false
  /// The reader has paged since the tap that opened the viewer.
  @State private var paged = false
  /// On the way out: a video stops before the cover goes.
  @State private var closing = false
  @State private var safeArea = EdgeInsets()
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// The long side a picture is decoded at. ImageIO never scales one up.
  static let fullPixels = 2048
  /// A drag this far, or a flick, closes the gallery.
  private static let closeDistance: CGFloat = 140

  /// VoiceOver keeps the buttons: a hidden close button cannot be found.
  private var chromeShown: Bool { !chromeHidden || voiceOver }

  private var hasVideo: Bool { media.contains(where: \.isVideo) }

  /// The tap on a hero that shows a video's poster starts that video. After a
  /// swipe, a video starts by itself only when the phone allows autoplay.
  private var autoplays: Bool { !paged || (UIAccessibility.isVideoAutoplayEnabled && !reduceMotion) }

  var body: some View {
    let fade = 1 - min(abs(drag) / 420, 1)
    ZStack {
      Color.black.opacity(fade).ignoresSafeArea()
      // The pages run under the bars, so a video takes its room from here.
      Color.clear
        .onGeometryChange(for: EdgeInsets.self, of: { $0.safeAreaInsets }, action: { safeArea = $0 })
        .allowsHitTesting(false)
      TabView(selection: $index) {
        ForEach(media.indices, id: \.self) { page in
          mediaPage(page).tag(page)
        }
      }
      .tabViewStyle(.page(indexDisplayMode: .never))
      .offset(y: drag)
      .ignoresSafeArea()
      // Tapped away, they leave the screen and the accessibility tree; a
      // drag down only fades them out with the black behind the picture.
      if chromeShown {
        chrome
          .opacity(drag == 0 ? 1 : 0)
          .allowsHitTesting(drag == 0)
          .transition(.opacity)
      }
    }
    .presentationBackground(.clear)
    // The drag down below is the only way out by gesture: the zoom's own
    // would fight the picture's pan and pinch.
    .interactiveDismissDisabled()
    .galleryZoomDestination(transition)
    .statusBarHidden()
    .persistentSystemOverlays(chromeShown ? .automatic : .hidden)
    .environment(\.colorScheme, .dark)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-gallery")
    .onChange(of: index) {
      paged = true
      prune()
      // A tap on a video goes to its controls and could not bring the buttons back.
      if media.indices.contains(index), media[index].isVideo { chromeHidden = false }
    }
    .onDisappear { if hasVideo { StoryVideoSession.release() } }
  }

  @ViewBuilder private func mediaPage(_ page: Int) -> some View {
    let near = abs(page - index) <= 1
    let label = media[page].label(page, of: media.count, lang: lang)
    switch media[page] {
    case .picture(let url):
      GalleryPage(
        url: url, placeholder: ImagePipeline.shared.cached(url, maxPixel: ImagePipeline.hero), lang: lang,
        near: near, label: label,
        loaded: {
          loaded[url] = $0
          prune()
        },
        tap: toggleChrome,
        drag: { drag = $0 },
        release: release
      )
    case .video(let video):
      GalleryVideoPage(
        video: video, lang: lang, label: label, current: page == index && !closing, near: near,
        autoplays: autoplays,
        // Clear of the buttons above and the strip below, so the player's own controls stay free.
        insets: EdgeInsets(
          top: safeArea.top + 60, leading: 0,
          bottom: safeArea.bottom + (media.count > 1 ? GalleryFilmstrip.side + 28 : Spacing.sm), trailing: 0),
        drag: { drag = $0 },
        release: release
      )
    }
  }

  /// Only the picture on screen and its neighbours stay as full bitmaps (up to 16 MB each);
  /// a page further away is read back from the pipeline when the reader reaches it.
  private func prune() {
    let near = Set(((index - 1)...(index + 1)).filter { media.indices.contains($0) }.compactMap { media[$0].still })
    loaded = loaded.filter { near.contains($0.key) }
  }

  /// The picture on screen, once there is a copy of it to share. Nil on a video.
  private var current: PipelineImage? {
    guard media.indices.contains(index), case .picture(let url) = media[index] else { return nil }
    return loaded[url] ?? ImagePipeline.shared.cached(url, maxPixel: ImagePipeline.hero)
  }

  /// The close, counter and share buttons on top; the strip of copies at
  /// the bottom, over a shade that keeps it readable on a light picture.
  private var chrome: some View {
    VStack(spacing: 0) {
      topBar
      Spacer(minLength: 0)
      if media.count > 1 {
        GalleryFilmstrip(media: media, lang: lang, index: $index)
          .padding(.bottom, Spacing.sm)
          .background(alignment: .bottom) {
            LinearGradient(colors: [.black.opacity(0), .black.opacity(0.55)], startPoint: .top, endPoint: .bottom)
              .frame(height: GalleryFilmstrip.side + 96)
              .ignoresSafeArea(edges: .bottom)
              .allowsHitTesting(false)
          }
      }
    }
  }

  private var topBar: some View {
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
      if media.count > 1 {
        Text("\(index + 1) / \(media.count)")
          .font(.inter(14, .semibold, relativeTo: .subheadline))
          .monospacedDigit()
          .contentTransition(.numericText(value: Double(index)))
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
      .simultaneousGesture(TapGesture().onEnded { track(.share(.image)) })
      .accessibilityLabel(lang == .vi ? "Chia sẻ hoặc lưu ảnh" : "Share or save the picture")
      .accessibilityIdentifier("story-gallery-share")
    } else {
      Color.clear.frame(width: 44, height: 44)
    }
  }

  private func toggleChrome() {
    withAnimation(Motion.quick) { chromeHidden.toggle() }
  }

  private func release(distance: CGFloat, velocity: CGFloat) {
    if distance > Self.closeDistance || velocity > 900 {
      close(flyOut: true)
    } else {
      withAnimation(Motion.spring) { drag = 0 }
    }
  }

  /// A drag down carries the picture off the bottom before the cover goes,
  /// unless the cover zooms back into the hero from where the drag left it.
  private func close(flyOut: Bool) {
    var still = Transaction()
    still.disablesAnimations = true
    guard Motion.enabled else {
      closing = true
      withTransaction(still) { dismiss() }
      return
    }
    closing = true
    guard flyOut, transition == nil else {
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

extension StoryMedia {
  /// "Picture 2 of 3" or "Video 1 of 3"; "Story picture" when it is the only one.
  func label(_ page: Int, of total: Int, lang: Lang) -> String {
    guard total > 1 else {
      if isVideo { return lang == .vi ? "Video của tin" : "Story video" }
      return lang == .vi ? "Ảnh của tin" : "Story picture"
    }
    let noun = isVideo ? "Video" : lang == .vi ? "Ảnh" : "Picture"
    return lang == .vi ? "\(noun) \(page + 1) trên \(total)" : "\(noun) \(page + 1) of \(total)"
  }
}

/// One picture: the full-size decode, the hero while it loads, or a note when
/// it cannot load.
private struct GalleryPage: View {
  let url: URL
  let placeholder: PipelineImage?
  let lang: Lang
  /// The page is the current one or next to it. A farther page lets its bitmap go.
  let near: Bool
  let label: String
  let loaded: (PipelineImage) -> Void
  let tap: () -> Void
  let drag: (CGFloat) -> Void
  let release: (CGFloat, CGFloat) -> Void

  @State private var picture: PipelineImage?
  @State private var failed = false

  var body: some View {
    Group {
      if let shown = picture ?? placeholder {
        ZoomableImage(image: shown.image, label: label, tap: tap, drag: drag, release: release)
          .readerImageFilter()
      } else if failed {
        VStack(spacing: Spacing.sm) {
          Image(systemName: "photo").font(.system(size: 32))
          Text(lang == .vi ? "Không tải được ảnh" : "Couldn't load the picture")
            .font(.inter(14, relativeTo: .subheadline))
        }
        .foregroundStyle(.white.opacity(0.6))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        .onTapGesture(perform: tap)
      } else {
        ProgressView().tint(.white)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .contentShape(Rectangle())
          .onTapGesture(perform: tap)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task(id: near ? url : nil) {
      guard near else {
        picture = nil
        return
      }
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
struct ZoomableImage: UIViewRepresentable {
  let image: UIImage
  let label: String
  var identifier = "story-gallery-image"
  let tap: () -> Void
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
    view.imageView.accessibilityIdentifier = identifier
    view.onTap = tap
    view.onDrag = drag
    view.onRelease = release
  }
}

/// The picture fitted at zoom 1, centered at every zoom. A double tap zooms
/// in on the point tapped or back out; a single tap, once it is clearly not
/// the first of two, is passed on. At zoom 1 a downward drag is the close
/// gesture, not a scroll.
final class ZoomView: UIScrollView, UIScrollViewDelegate {
  let imageView = UIImageView()
  var onTap: () -> Void = {}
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
    addSubview(imageView)

    let doubleTap = UITapGestureRecognizer(target: self, action: #selector(doubleTapped(_:)))
    doubleTap.numberOfTapsRequired = 2
    addGestureRecognizer(doubleTap)
    let singleTap = UITapGestureRecognizer(target: self, action: #selector(singleTapped))
    singleTap.require(toFail: doubleTap)
    addGestureRecognizer(singleTap)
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
    isScrollEnabled = false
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

  func scrollViewDidZoom(_ scrollView: UIScrollView) {
    center()
    // Nothing to scroll at zoom 1: the drag belongs to paging and closing.
    isScrollEnabled = isZoomed
  }

  @objc private func singleTapped() { onTap() }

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
    return super.gestureRecognizerShouldBegin(gestureRecognizer)
  }
}
