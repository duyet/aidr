import AIDRKit
import Observation
import SwiftUI

/// Where the story's picture stands. A story with no video and no picture, or
/// only a blank one, has no hero at all. A video with nothing to show keeps the
/// `loading` placeholder, so it can still be opened.
enum HeroState {
  case absent
  case loading
  case ready(PipelineImage)
}

/// How far the story is scrolled, for the hero alone. Only the hero reads
/// `offset`, so a scroll frame redraws the hero and not the whole page.
@MainActor
@Observable
final class StoryScroll {
  /// Negative while the reader pulls down past the top.
  var offset: CGFloat = 0
  /// How far the reader pulls up past the end. Only the pull hint reads it.
  var endPull: CGFloat = 0
  /// A finger is on the story.
  var dragging = false
}

/// The picture at its own shape over a heavily blurred, darkened copy of
/// itself, so a link card keeps its text. A soft scrim carries it into the
/// page; the credit sits under it, never over the picture's own text. The frame follows the picture down to a tall
/// phone shape, so a short scroll shows the rest of it. Pulling past the top
/// opens whatever is still cropped. A tap opens the pictures and videos full
/// screen; a play badge says there is a video, and a count that there is more.
struct StoryHero: View {
  let state: HeroState
  let glyph: String
  let scroll: StoryScroll
  let hasVideo: Bool
  /// How many pictures and videos the viewer holds, and how VoiceOver says it.
  let count: Int
  let countLabel: String
  let openLabel: String
  let open: () -> Void
  /// The page's namespace: the gallery grows out of the hero and back into it.
  var transition: Namespace.ID? = nil

  private var picture: PipelineImage? {
    guard case .ready(let picture) = state else { return nil }
    return picture
  }

  /// A placeholder has nothing to open unless a video is behind it.
  private var canOpen: Bool { picture != nil || hasVideo }

  var body: some View {
    // The box follows the picture, from a tall 9:16 up to a wide 2:1. A square
    // crop was hiding the bottom of post pictures; this lets a short scroll
    // bring that part on screen.
    let aspect = min(max(picture?.aspect ?? 1.6, 0.56), 2.0)
    let pull = Motion.enabled ? max(0, -scroll.offset) : 0
    Color.clear
      .aspectRatio(aspect, contentMode: .fit)
      .overlay {
        GeometryReader { box in
          // The box gains the pull above it; past a third taller than the
          // picture's shape, PictureLayers shows the picture whole.
          let height = box.size.height + pull
          layers(aspect: box.size.width / max(height, 1))
            .readerImageFilter()
            .frame(width: box.size.width, height: height)
            .offset(y: -pull)
        }
      }
      .overlay(alignment: .bottom) { scrim }
      .overlay(alignment: .top) { statusScrim.offset(y: -pull) }
      .overlay { if hasVideo { playBadge } }
      .overlay(alignment: .bottomTrailing) { if canOpen, count > 1 { countBadge } }
      .animation(Motion.spring, value: aspect)
      .contentShape(Rectangle())
      .onTapGesture { if canOpen { open() } }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(openLabel)
      .accessibilityValue(count > 1 ? countLabel : "")
      .accessibilityAddTraits([.isButton, .isImage])
      .accessibilityAction { if canOpen { open() } }
      .accessibilityHidden(!canOpen)
      .accessibilityIdentifier("story-hero")
      .galleryZoomSource(transition)
  }

  private var playBadge: some View {
    Image(systemName: "play.circle.fill")
      .font(.system(size: 64))
      .symbolRenderingMode(.palette)
      .foregroundStyle(.white, .black.opacity(0.55))
      .shadow(color: .black.opacity(0.3), radius: 8)
      .allowsHitTesting(false)
  }

  private var countBadge: some View {
    Label("\(count)", systemImage: "square.on.square")
      .font(.inter(12, .semibold, relativeTo: .caption))
      .monospacedDigit()
      .foregroundStyle(.white)
      .padding(.horizontal, Spacing.sm)
      .padding(.vertical, 4)
      .background(.black.opacity(0.55), in: Capsule())
      .padding(.trailing, Spacing.lg)
      .padding(.bottom, Spacing.xl)
      .allowsHitTesting(false)
  }

  @ViewBuilder private func layers(aspect: CGFloat) -> some View {
    if let picture {
      PictureLayers(picture: picture, boxAspect: aspect, blur: 28)
    } else {
      TopicPlaceholder(glyph: glyph, glyphSize: 44)
    }
  }

  /// The page color fading down from the top edge, so the clock and the back
  /// button read over a bright picture in either appearance.
  private var statusScrim: some View {
    LinearGradient(
      colors: [Palette.background.opacity(0.6), Palette.background.opacity(0)], startPoint: .top, endPoint: .bottom
    )
    .frame(height: Self.statusScrimHeight)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  /// The status bar's height on a Dynamic Island phone, plus a little fade.
  static let statusScrimHeight: CGFloat = 100

  private var scrim: some View {
    LinearGradient(
      stops: [
        .init(color: Palette.background.opacity(0), location: 0),
        .init(color: Palette.background.opacity(0.85), location: 0.7),
        .init(color: Palette.background, location: 1),
      ], startPoint: .top, endPoint: .bottom
    )
    .frame(height: 48)
    .allowsHitTesting(false)
  }
}
