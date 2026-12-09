import AIDRKit
import SwiftUI

/// The hero zoom from a row or picture into its story. Each tab puts its own
/// namespace in the environment; a row calls `.storyZoomSource(id:)` and
/// RouteDestination adds the matching `.navigationTransition(.zoom)`.
extension EnvironmentValues {
  @Entry var storyZoom: Namespace.ID? = nil
}

enum StoryZoom {
  /// Off until the zoom is checked on a device: a sideways swipe in the story
  /// pager can send the way back to the wrong row, and the swipe down can
  /// fight the pull to close.
  static let enabled = false
}

private struct StoryZoomSource: ViewModifier {
  let id: String
  @Environment(\.storyZoom) private var namespace

  func body(content: Content) -> some View {
    if let namespace, StoryZoom.enabled, Motion.enabled {
      content.matchedTransitionSource(id: id, in: namespace)
    } else {
      content
    }
  }
}

extension View {
  /// Marks this view as where the story `id` zooms from.
  func storyZoomSource(id: String) -> some View { modifier(StoryZoomSource(id: id)) }
}
