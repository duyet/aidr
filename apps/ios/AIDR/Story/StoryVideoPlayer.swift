import AIDRKit
import AVFoundation
import AVKit
import SwiftUI

/// A story's video as its poster with a play mark.
struct StoryVideoTile: View {
  let video: StoryVideo
  let glyph: String
  let lang: Lang
  let index: Int
  let play: () -> Void

  var body: some View {
    Button(action: play) {
      StoryPicture(url: video.poster, boxAspect: 16.0 / 9.0, glyph: glyph, maxPixel: 900, radius: 12)
        .overlay {
          Image(systemName: "play.circle.fill")
            .font(.system(size: 56))
            .symbolRenderingMode(.palette)
            .foregroundStyle(.white, .black.opacity(0.55))
        }
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Phát video" : "Play video")
    .accessibilityIdentifier("story-video-\(index)")
  }
}

/// The video full screen, with sound even when the ring switch is on silent.
/// A file the player cannot open is shown in Safari instead.
struct StoryVideoPlayer: View {
  let url: URL
  let lang: Lang

  @Environment(\.dismiss) private var dismiss
  @State private var player: AVPlayer?
  @State private var failed = false

  var body: some View {
    if failed {
      StorySafariView(url: url).ignoresSafeArea()
    } else {
      VStack(spacing: 0) {
        HStack {
          Button {
            dismiss()
          } label: {
            Image(systemName: "xmark")
              .font(.system(size: 17, weight: .semibold))
              .frame(width: 44, height: 44)
          }
          .accessibilityLabel(lang == .vi ? "Đóng" : "Close")
          .accessibilityIdentifier("story-video-close")
          Spacer()
        }
        .foregroundStyle(.white)
        .padding(.horizontal, Spacing.sm)
        VideoPlayer(player: player)
      }
      .background(Color.black.ignoresSafeArea())
      .task { await play() }
      .onDisappear(perform: stop)
    }
  }

  /// Runs while the player is up, watching for a load or playback failure.
  private func play() async {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .moviePlayback)
    try? session.setActive(true)
    let item = AVPlayerItem(url: url)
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

  private func stop() {
    player?.pause()
    player = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
