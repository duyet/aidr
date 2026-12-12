import AIDRKit
import SwiftUI

/// The paper of a story page. It follows the reader's appearance: in dark, the
/// Feed's dark paper with a soft wash of the picture's own average color across
/// the middle; in light, the page background with a pale wash of that color.
/// Both edges are plain paper, so two pages of different pictures meet with no
/// seam while they slide past each other.
///
/// The dark wash is pulled dark enough (Ambient.maxBrightness) that white text
/// and every keyword ink keep AA contrast; the light wash is pulled pale enough
/// (Ambient.minLightLuminance) for the same. The wash is left out with Reduce
/// Transparency and Increase Contrast, and it settles in without a fade with
/// Reduce Motion.
struct BriefAmbientBackground: View {
  let url: URL?

  @State private var tint: AmbientTint?
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.colorScheme) private var scheme

  /// #161513, the Feed's dark paper.
  static let paper = Color(hex: "#161513")

  init(url: URL?) {
    self.url = url
    // A picture seen before is in the first frame, with no fade.
    _tint = State(initialValue: url.flatMap { AmbientTintStore.shared.cached($0) })
  }

  private var washed: Bool { !reduceTransparency && contrast == .standard }

  /// The plain paper the wash fades into.
  private var base: Color { scheme == .dark ? Self.paper : Palette.background }

  var body: some View {
    ZStack {
      base
      if washed, let tint {
        let wash = Self.color(scheme == .dark ? Ambient.wash(for: tint) : Ambient.lightWash(for: tint))
        LinearGradient(
          stops: [
            .init(color: base, location: 0),
            .init(color: wash, location: 0.3),
            .init(color: wash, location: 0.7),
            .init(color: base, location: 1),
          ], startPoint: .top, endPoint: .bottom)
      }
    }
    .ignoresSafeArea()
    .accessibilityHidden(true)
    .task(id: url) {
      guard washed, let url else { return }
      let found = await AmbientTintStore.shared.tint(for: url)
      if Task.isCancelled || found == tint { return }
      withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.6)) { tint = found }
    }
  }

  private static func color(_ tint: AmbientTint) -> Color {
    Color(red: tint.red, green: tint.green, blue: tint.blue)
  }
}
