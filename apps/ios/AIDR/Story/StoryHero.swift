import AIDRKit
import Observation
import SwiftUI

/// Where the story's picture stands. A story with no picture, or only a blank
/// one, has no hero at all.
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
}

/// The picture at its own shape over a heavily blurred, darkened copy of
/// itself, so a link card keeps its text. A soft scrim carries it into the
/// page and holds the caption. The frame follows the picture down to a tall
/// phone shape, so a short scroll shows the rest of it. Pulling past the top
/// opens whatever is still cropped. A tap opens the pictures full screen.
struct StoryHero: View {
  let state: HeroState
  let glyph: String
  let caption: String?
  let scroll: StoryScroll
  let openLabel: String
  let open: () -> Void
  /// The page's namespace: the gallery grows out of the hero and back into it.
  var transition: Namespace.ID? = nil

  private var picture: PipelineImage? {
    guard case .ready(let picture) = state else { return nil }
    return picture
  }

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
      .animation(Motion.spring, value: aspect)
      .contentShape(Rectangle())
      .onTapGesture { if picture != nil { open() } }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(openLabel)
      .accessibilityAddTraits([.isButton, .isImage])
      .accessibilityAction { if picture != nil { open() } }
      // A placeholder has nothing to open.
      .accessibilityHidden(picture == nil)
      .accessibilityIdentifier("story-hero")
      .galleryZoomSource(transition)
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
    ZStack(alignment: .bottomLeading) {
      LinearGradient(
        stops: [
          .init(color: Palette.background.opacity(0), location: 0),
          .init(color: Palette.background.opacity(0.85), location: 0.7),
          .init(color: Palette.background, location: 1),
        ], startPoint: .top, endPoint: .bottom)
      if let caption {
        Text(caption)
          .font(.inter(12, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
          .padding(.horizontal, Spacing.xl)
          .padding(.bottom, 6)
      }
    }
    .frame(height: caption == nil ? 48 : 64)
    .allowsHitTesting(false)
  }
}
