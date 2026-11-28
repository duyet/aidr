import AIDRKit
import SwiftUI

/// What a story's push needs to zoom out of the row that opened it. TodayView
/// puts it in the environment of its NavigationStack, so StoryScreen reads it
/// when Today pushed it, and a push from another tab just slides in.
struct StoryZoom {
  let namespace: Namespace.ID
  /// The matchedTransitionSource id of the row that was tapped.
  let origin: Binding<String?>
}

/// Opens a route from a row, remembering which row it was so the zoom starts there.
struct StoryOpener {
  let open: @MainActor (Route, _ origin: String) -> Void
}

private struct StoryZoomKey: EnvironmentKey {
  static var defaultValue: StoryZoom? { nil }
}

private struct StoryOpenerKey: EnvironmentKey {
  static var defaultValue: StoryOpener? { nil }
}

extension EnvironmentValues {
  var storyZoom: StoryZoom? {
    get { self[StoryZoomKey.self] }
    set { self[StoryZoomKey.self] = newValue }
  }

  var storyOpener: StoryOpener? {
    get { self[StoryOpenerKey.self] }
    set { self[StoryOpenerKey.self] = newValue }
  }
}

/// Marks a thumbnail (or a whole row) as the start of the zoom into a story.
private struct ZoomSource: ViewModifier {
  let id: String
  @Environment(\.storyZoom) private var zoom

  func body(content: Content) -> some View {
    if let zoom {
      content.matchedTransitionSource(id: id, in: zoom.namespace)
    } else {
      content
    }
  }
}

/// The story page zooms out of the row Today recorded, unless motion is off.
struct ZoomDestination: ViewModifier {
  let storyID: String
  @Environment(\.storyZoom) private var zoom

  func body(content: Content) -> some View {
    if let zoom, Motion.enabled {
      content.navigationTransition(.zoom(sourceID: zoom.origin.wrappedValue ?? storyID, in: zoom.namespace))
    } else {
      content
    }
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
  func zoomSource(_ id: String) -> some View { modifier(ZoomSource(id: id)) }
  func scrollFade() -> some View { modifier(ScrollFade()) }
}
