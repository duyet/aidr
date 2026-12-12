import AIDRKit
import AVFoundation
import AVKit
import SwiftUI
import UIKit

/// Sound for a story's video, even when the ring switch is on silent.
enum StoryVideoSession {
  static func activate() {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .moviePlayback)
    try? session.setActive(true)
  }

  /// Hands the sound back to whatever played before.
  static func release() {
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}

/// One video of the viewer: its poster with a play button, then the system
/// player in the same page. Only the page on screen holds a player, so a swipe
/// away or closing the viewer stops it. A file the player cannot open offers
/// the browser instead.
struct GalleryVideoPage: View {
  let video: StoryVideo
  let lang: Lang
  let label: String
  /// The page on screen of a viewer that is staying open.
  let current: Bool
  /// The current page or next to it, which loads its poster.
  let near: Bool
  let autoplays: Bool
  let insets: EdgeInsets
  let drag: (CGFloat) -> Void
  let release: (CGFloat, CGFloat) -> Void

  @State private var player: AVPlayer?
  /// The reader tapped play on this visit to the page.
  @State private var tapped = false
  @State private var failed = false
  @State private var poster: PipelineImage?
  @State private var web: StoryLink?

  private var active: Bool { current && !failed && (autoplays || tapped) }

  var body: some View {
    content
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .padding(insets)
      .ignoresSafeArea()
      .task(id: active) {
        if active { await play() }
      }
      .task(id: near ? video.poster : nil) {
        guard near, let url = video.poster else {
          poster = nil
          return
        }
        let loaded = await ImagePipeline.shared.load(url, maxPixel: StoryGallery.fullPixels)
        if !Task.isCancelled { poster = loaded }
      }
      .onChange(of: current) { _, now in
        if !now {
          stop()
          tapped = false
        }
      }
      .onDisappear { stop() }
      .fullScreenCover(item: $web) { link in
        StorySafariView(url: link.url).ignoresSafeArea()
      }
  }

  @ViewBuilder private var content: some View {
    if let player {
      InlineVideo(player: player, drag: drag, release: release)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label)
        .accessibilityIdentifier("story-gallery-video")
    } else if failed {
      failure
    } else {
      still
    }
  }

  private var still: some View {
    ZStack {
      // The picture page's view, for its drag down to close.
      if let poster {
        ZoomableImage(
          image: poster.image, label: label, identifier: "story-gallery-poster", tap: { tapped = true }, drag: drag,
          release: release
        )
        .readerImageFilter()
      }
      Button {
        tapped = true
      } label: {
        Image(systemName: "play.circle.fill")
          .font(.system(size: 64))
          .symbolRenderingMode(.palette)
          .foregroundStyle(.white, .black.opacity(0.55))
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang == .vi ? "Phát video" : "Play video")
      .accessibilityIdentifier("story-gallery-play")
    }
  }

  private var failure: some View {
    VStack(spacing: Spacing.md) {
      Image(systemName: "video.slash").font(.system(size: 32))
      Text(lang == .vi ? "Không phát được video" : "Couldn't play the video")
        .font(.inter(14, relativeTo: .subheadline))
      Button(lang == .vi ? "Mở trong trình duyệt" : "Open in browser") {
        web = StoryLink(url: video.url)
      }
      .buttonStyle(.bordered)
      .accessibilityIdentifier("story-gallery-video-browser")
    }
    .foregroundStyle(.white.opacity(0.7))
  }

  /// Runs while the video is up, watching for a load or playback failure.
  private func play() async {
    StoryVideoSession.activate()
    let item = AVPlayerItem(url: playableURL)
    let next = AVPlayer(playerItem: item)
    player = next
    next.play()
    while !Task.isCancelled {
      if item.status == .failed {
        stop()
        failed = true
        return
      }
      try? await Task.sleep(for: .milliseconds(300))
    }
  }

  /// The story's file. The UI tests' fixture has no network, and the system
  /// player loads past it, so there every video is a clip in the app bundle.
  private var playableURL: URL {
    #if DEBUG
      if let clip = AppStoreFixture.localVideo(for: video.url) { return clip }
    #endif
    return video.url
  }

  private func stop() {
    guard let player else { return }
    player.pause()
    self.player = nil
    // After the pause: a session with a running player refuses to deactivate.
    StoryVideoSession.release()
  }
}

/// The system player inside a page, with the viewer's drag down to close
/// beside its own controls. A sideways drag is left to the pager.
private struct InlineVideo: UIViewControllerRepresentable {
  let player: AVPlayer
  let drag: (CGFloat) -> Void
  let release: (CGFloat, CGFloat) -> Void

  func makeCoordinator() -> VideoCloseDrag { VideoCloseDrag() }

  func makeUIViewController(context: Context) -> AVPlayerViewController {
    let controller = AVPlayerViewController()
    controller.allowsPictureInPicturePlayback = false
    controller.view.backgroundColor = .clear
    let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(VideoCloseDrag.panned(_:)))
    pan.delegate = context.coordinator
    controller.view.addGestureRecognizer(pan)
    return controller
  }

  func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {
    if controller.player !== player { controller.player = player }
    context.coordinator.drag = drag
    context.coordinator.release = release
  }

  static func dismantleUIViewController(_ controller: AVPlayerViewController, coordinator: VideoCloseDrag) {
    controller.player?.pause()
    controller.player = nil
  }
}

@MainActor
private final class VideoCloseDrag: NSObject, UIGestureRecognizerDelegate {
  var drag: (CGFloat) -> Void = { _ in }
  var release: (CGFloat, CGFloat) -> Void = { _, _ in }

  @objc func panned(_ pan: UIPanGestureRecognizer) {
    // In the window: the player itself moves with the drag.
    let distance = pan.translation(in: nil).y
    switch pan.state {
    case .changed: drag(distance)
    case .ended: release(distance, pan.velocity(in: nil).y)
    case .cancelled, .failed: release(0, 0)
    default: break
    }
  }

  func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard let pan = gestureRecognizer as? UIPanGestureRecognizer else { return true }
    let velocity = pan.velocity(in: nil)
    return velocity.y > abs(velocity.x)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
