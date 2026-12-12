import AIDRKit
import AVFoundation
import AVKit
import SwiftUI
import UIKit

enum StoryVideoSession {
  static func activate() {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .moviePlayback)
    try? session.setActive(true)
  }

  static func release() {
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}

struct GalleryVideoPage: View {
  let video: StoryVideo
  let lang: Lang
  let label: String
  let current: Bool
  let near: Bool
  let autoplays: Bool
  let insets: EdgeInsets
  let drag: (CGFloat) -> Void
  let release: (CGFloat, CGFloat) -> Void

  @State private var player: AVPlayer?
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
    StoryVideoSession.release()
  }
}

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
