import AIDRKit
import Observation
import SwiftUI

enum HeroState {
  case absent
  case loading
  case ready(PipelineImage)
}

@MainActor
@Observable
final class StoryScroll {
  var offset: CGFloat = 0
  var endPull: CGFloat = 0
  var dragging = false
}

/// "Play" or the number of pictures, on the story picture.
struct StoryMediaBadge: View {
  let hasVideo: Bool
  let count: Int

  var body: some View {
    HStack(spacing: 4) {
      Image(systemName: hasVideo ? "play.fill" : "square.on.square")
      if count > 1 { Text("\(count)") }
    }
    .font(.inter(12, .semibold, relativeTo: .caption))
    .monospacedDigit()
    .foregroundStyle(.white)
    .padding(.horizontal, Spacing.sm)
    .padding(.vertical, 4)
    .background(.black.opacity(0.55), in: Capsule())
  }
}

struct StoryHero: View {
  let state: HeroState
  let glyph: String
  let scroll: StoryScroll
  let hasVideo: Bool
  let count: Int
  let countLabel: String
  let openLabel: String
  /// True when the image credit sits at the bottom, so the badge steps above it.
  var creditLift = false
  /// On a wide iPad the page is a column, so the picture is a card in it: no fade, no stretch.
  var framed = false
  /// False at accessibility text sizes, where the page stacks the badge over the image credit.
  var showsBadge = true
  let open: () -> Void
  var transition: Namespace.ID? = nil

  private var picture: PipelineImage? {
    guard case .ready(let picture) = state else { return nil }
    return picture
  }

  private var canOpen: Bool { picture != nil || hasVideo }

  var body: some View {
    // A tall picture at column width would push the headline off the screen.
    let aspect = min(max(picture?.aspect ?? 1.6, framed ? 1.25 : 0.56), 2.0)
    let pull = Motion.enabled && !framed ? max(0, -scroll.offset) : 0
    Color.clear
      .aspectRatio(aspect, contentMode: .fit)
      .overlay {
        // The still compares image identity, so a pull only changes the scale.
        // A GeometryReader here would lay the blur out again on every frame.
        HeroStill(
          picture: picture, glyph: glyph, boxAspect: aspect,
          token: "\(glyph)|\(aspect)|\(picture.map { "\(ObjectIdentifier($0.image))|\($0.aspect)" } ?? "none")")
          .readerImageFilter()
          // Inside the pull effect: a clip around it would cut off the stretched picture.
          .clipShape(RoundedRectangle(cornerRadius: framed ? Radius.card : 0, style: .continuous))
          .visualEffect { content, proxy in
            let height = proxy.size.height
            let scale = pull > 0 && height > 0 ? (height + pull) / height : 1
            return content.scaleEffect(y: scale, anchor: .bottom)
          }
      }
      .overlay(alignment: .bottom) { if !framed { scrim } }
      .overlay(alignment: .top) { if !framed { statusScrim.offset(y: -pull) } }
      .overlay(alignment: .bottomTrailing) { if showsBadge, canOpen, hasVideo || count > 1 { mediaBadge } }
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

  private var mediaBadge: some View {
    StoryMediaBadge(hasVideo: hasVideo, count: count)
      .padding(.trailing, framed ? Spacing.md : Spacing.lg)
      .padding(.bottom, framed ? (creditLift ? Spacing.xxl : Spacing.md) : creditLift ? Spacing.xxl + Spacing.xl : Spacing.xl)
      .allowsHitTesting(false)
  }

  private struct HeroStill: View, Equatable {
    let picture: PipelineImage?
    let glyph: String
    let boxAspect: CGFloat
    /// Sendable, so equality stays off the main actor. The picture itself is not.
    nonisolated let token: String

    nonisolated static func == (lhs: HeroStill, rhs: HeroStill) -> Bool {
      lhs.token == rhs.token
    }

    var body: some View {
      Group {
        if let picture {
          PictureLayers(picture: picture, boxAspect: boxAspect, blur: 28)
        } else {
          TopicPlaceholder(glyph: glyph, glyphSize: 44)
        }
      }
    }
  }

  private var statusScrim: some View {
    LinearGradient(
      colors: [Palette.background.opacity(0.6), Palette.background.opacity(0)], startPoint: .top, endPoint: .bottom
    )
    .frame(height: Self.statusScrimHeight)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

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
