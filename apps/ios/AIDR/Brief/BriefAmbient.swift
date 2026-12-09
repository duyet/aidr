import AIDRKit
import SwiftUI

/// The paper of a story page: the Feed's dark paper with a soft wash of the
/// picture's own average color across the middle, fading back to plain paper at
/// the top and the bottom edge. Both edges are plain paper, so two pages of
/// different pictures meet with no seam while they slide past each other.
///
/// The wash is pulled dark enough (Ambient.maxBrightness) that white text and
/// every keyword ink keep AA contrast. It is left out with Reduce Transparency
/// and Increase Contrast, and it settles in without a fade with Reduce Motion.
struct BriefAmbientBackground: View {
  let url: URL?

  @State private var tint: AmbientTint?
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorSchemeContrast) private var contrast

  /// #161513, the Feed's paper.
  static let paper = Color(hex: "#161513")

  init(url: URL?) {
    self.url = url
    // A picture seen before is in the first frame, with no fade.
    _tint = State(initialValue: url.flatMap { AmbientTintStore.shared.cached($0) })
  }

  private var washed: Bool { !reduceTransparency && contrast == .standard }

  var body: some View {
    ZStack {
      Self.paper
      if washed, let tint {
        let wash = Self.color(Ambient.wash(for: tint))
        LinearGradient(
          stops: [
            .init(color: Self.paper, location: 0),
            .init(color: wash, location: 0.3),
            .init(color: wash, location: 0.7),
            .init(color: Self.paper, location: 1),
          ], startPoint: .top, endPoint: .bottom)
      }
    }
    .ignoresSafeArea()
    .accessibilityHidden(true)
    .task(id: url) {
      guard washed, let url else { return }
      let found = await AmbientTintStore.shared.tint(for: url)
      if Task.isCancelled { return }
      withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.6)) { tint = found }
    }
  }

  private static func color(_ tint: AmbientTint) -> Color {
    Color(red: tint.red, green: tint.green, blue: tint.blue)
  }
}
