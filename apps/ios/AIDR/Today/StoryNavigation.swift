import AIDRKit
import SwiftUI

/// Opens a route from a row. TodayView puts it in the environment of its
/// NavigationStack so a row pushes onto Today's path; elsewhere a row is a
/// plain NavigationLink.
struct StoryOpener {
  let open: @MainActor (Route) -> Void
}

private struct StoryOpenerKey: EnvironmentKey {
  static var defaultValue: StoryOpener? { nil }
}

extension EnvironmentValues {
  var storyOpener: StoryOpener? {
    get { self[StoryOpenerKey.self] }
    set { self[StoryOpenerKey.self] = newValue }
  }
}

/// Rows fade and settle a little as they scroll in and out of the page.
private struct ScrollFade: ViewModifier {
  func body(content: Content) -> some View {
    let moving = Motion.enabled
    content.scrollTransition { view, phase in
      view
        .opacity(moving && !phase.isIdentity ? 0.55 : 1)
        .scaleEffect(moving && !phase.isIdentity ? 0.97 : 1)
    }
  }
}

extension View {
  func scrollFade() -> some View { modifier(ScrollFade()) }
}
