import AIDRKit
import SwiftUI
import UIKit

/// The day's video as a full-screen vertical page, like a Reel. It autoplays
/// muted once the page settles and is removed (so it stops) the moment the
/// reader leaves. A tap hides the title, the buttons and the bars, and a
/// second tap brings them back. The poster stays up until the
/// first frame plays, and stays for good when the player cannot start, with a
/// way out to YouTube.
struct BriefVideoPage: View {
  let video: BriefVideo
  let lang: Lang
  let insets: EdgeInsets
  /// The page the reader has settled on, with the app in the foreground.
  let active: Bool
  @State private var player = BriefPlayer()
  /// Set by the reader's tap when autoplay is off.
  @State private var started = false
  /// Title, buttons and bars are off the picture.
  @State private var clear = false
  /// The band under the video that holds the title and the buttons.
  @State private var bandHeight: CGFloat = 0
  @Environment(AppState.self) private var appState
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Reduce Motion and the system's video autoplay setting both keep a video
  /// from starting by itself.
  private var autoplays: Bool { UIAccessibility.isVideoAutoplayEnabled && !reduceMotion }
  private var mounted: Bool { active && (autoplays || started) }
  private var showsVideo: Bool { player.state == .playing || player.state == .paused }

  var body: some View {
    GeometryReader { page in
      ZStack {
        backdrop(in: page.size)
        stage(in: page.size)
          .onTapGesture { if showsVideo { clear = true } }
        scrims.opacity(clear ? 0 : 1)
        chrome
          .opacity(clear ? 0 : 1)
          .allowsHitTesting(!clear)
        // Covers the picture only while the bars are hidden, so a second tap
        // brings the title and the buttons back. Swipes still page.
        Color.clear.contentShape(Rectangle())
          .onTapGesture { clear = false }
          .allowsHitTesting(showsVideo && clear)
          .accessibilityHidden(true)
        Color.clear.frame(width: 1, height: 1)
          .accessibilityElement()
          .accessibilityIdentifier("brief-video-state")
          .accessibilityValue(player.state.rawValue)
      }
      .frame(width: page.size.width, height: page.size.height)
    }
    .background(Color(hex: "#161513"))
    .environment(\.colorScheme, .dark)
    .onChange(of: mounted, initial: true) { _, isMounted in player.mounted(isMounted) }
    .onChange(of: active) { _, isActive in
      if !isActive {
        started = false
        clear = false
      }
    }
    .onChange(of: clear) { _, on in
      appState.briefChromeHidden = on && active
    }
    .sensoryFeedback(.selection, trigger: player.muted)
    .onDisappear { appState.briefChromeHidden = false }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier(clear ? "brief-video-clear" : "brief-video")
  }

  // MARK: Layers

  /// The poster, tiny and scaled up, under the video: the bars a narrower
  /// frame leaves are the video's own colors.
  private func backdrop(in page: CGSize) -> some View {
    BriefImage(urls: video.posterURLs, maxPixel: ImagePipeline.backdrop) { image in
      image.resizable().interpolation(.high).scaledToFill().opacity(0.7)
    } placeholder: {
      Color.clear
    }
    .overlay(Color.black.opacity(0.25))
    // Fill-scaled art is wider than the page; without a fixed frame it would
    // widen the whole stack.
    .frame(width: page.width, height: page.height)
    .clipped()
    .accessibilityHidden(true)
  }

  private func stageRect(in page: CGSize) -> CGRect {
    if video.isShort {
      return BriefVideoLayout.stage(
        in: page, top: insets.top + Spacing.md, bottom: bandHeight, aspect: 9.0 / 16.0)
    }
    let height = page.width * 9.0 / 16.0
    return CGRect(x: 0, y: (page.height - height) / 2, width: page.width, height: height)
  }

  private func stage(in page: CGSize) -> some View {
    let rect = stageRect(in: page)
    return ZStack {
      if mounted, let html = BriefPlayerHTML.document(videoId: video.id) {
        BriefYouTubePlayer(html: html, player: player)
          .opacity(showsVideo ? 1 : 0)
      }
      if !showsVideo { poster }
    }
    .frame(width: rect.width, height: rect.height)
    .clipped()
    .position(x: rect.midX, y: rect.midY)
    .frame(width: page.width, height: page.height)
    .accessibilityHidden(true)
  }

  private var poster: some View {
    BriefImage(urls: video.posterURLs, maxPixel: ImagePipeline.poster) { image in
      image.resizable().scaledToFill()
    } placeholder: {
      Color.black
    }
    .clipped()
    .overlay {
      ZStack {
        Color.black.opacity(player.state == .failed ? 0.45 : 0.12)
        stateOverlay
      }
    }
    .transition(.opacity)
  }

  @ViewBuilder private var stateOverlay: some View {
    switch player.state {
    case .loading:
      ProgressView().controlSize(.large).tint(.white)
    case .idle where !mounted && !autoplays:
      Button { started = true } label: {
        Image(systemName: "play.fill")
          .font(.system(size: 30))
          .foregroundStyle(.white)
          .frame(width: 76, height: 76)
          .aidrGlass(.tinted(.black.opacity(0.3), interactive: true), in: Circle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(lang == .vi ? "Phát video" : "Play video")
      .accessibilityIdentifier("brief-video-play")
    default:
      EmptyView()
    }
  }

  /// Keeps the title and the buttons legible over any frame.
  private var scrims: some View {
    VStack(spacing: 0) {
      LinearGradient(colors: [.black.opacity(0.5), .clear], startPoint: .top, endPoint: .bottom)
        .frame(height: insets.top + 90)
      Spacer()
      // Dark enough under the tab bar that its glass draws dark over any poster.
      LinearGradient(colors: [.clear, .black.opacity(0.9)], startPoint: .top, endPoint: .bottom)
        .frame(height: insets.bottom + 250)
    }
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private var chrome: some View {
    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: 0)
      band
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  /// The title, the chip and the buttons, in a band under the video. Its
  /// height is measured, so the video sits above it and never under it.
  private var band: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let title = video.title {
        Text(title)
          .font(.headline(19, .semibold, relativeTo: .headline))
          .lineLimit(2)
          .minimumScaleFactor(0.85)
          .foregroundStyle(BriefInk.text)
          .shadow(color: .black.opacity(0.4), radius: 6, y: 1)
      }
      HStack(spacing: Spacing.md) {
        Text(lang == .vi ? "BẢN TIN VIDEO" : "VIDEO BRIEFING")
          .font(.mono(11, weight: .semibold))
          .tracking(1)
          .foregroundStyle(BriefInk.text)
          .padding(.horizontal, 12)
          .padding(.vertical, 8)
          .aidrGlass(.tinted(.black.opacity(0.3), interactive: false), in: Capsule())
        if player.state == .failed {
          Text(lang == .vi ? "Không phát được ở đây" : "Can’t play here")
            .font(.inter(14, .medium, relativeTo: .subheadline))
            .foregroundStyle(BriefInk.text.opacity(0.85))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
      }
      .padding(.top, Spacing.sm)
      HStack(spacing: Spacing.md) {
        watchButton(prominent: player.state == .failed)
        Spacer()
        soundButton
      }
      .padding(.top, Spacing.md)
    }
    .padding(.top, Spacing.md)
    .padding(.horizontal, Spacing.xl)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .onGeometryChange(for: CGFloat.self, of: { proxy in proxy.size.height }, action: { height in bandHeight = height })
  }

  private func watchButton(prominent: Bool) -> some View {
    Link(destination: video.watchURL) {
      Label(lang == .vi ? "Xem trên YouTube" : "Watch on YouTube", systemImage: "arrow.up.right")
        .font(.inter(14, .semibold, relativeTo: .subheadline))
        .foregroundStyle(prominent ? Palette.signalInk : BriefInk.text)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background {
          if prominent {
            Capsule().fill(Palette.signal)
          } else {
            Capsule().fill(.clear).aidrGlass(.tinted(.black.opacity(0.3), interactive: false), in: Capsule())
          }
        }
    }
    .accessibilityIdentifier("brief-video-youtube")
  }

  private var soundButton: some View {
    Button { player.toggleMute() } label: {
      Image(systemName: player.muted ? "speaker.slash.fill" : "speaker.wave.2.fill")
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(BriefInk.text)
        .frame(width: 44, height: 44)
        .aidrGlass(.tinted(.black.opacity(0.3), interactive: true), in: Circle())
    }
    .buttonStyle(.plain)
    .opacity(showsVideo ? 1 : 0)
    .accessibilityLabel(
      player.muted ? (lang == .vi ? "Bật tiếng" : "Turn sound on") : (lang == .vi ? "Tắt tiếng" : "Turn sound off")
    )
    .accessibilityIdentifier("brief-video-sound")
  }
}
