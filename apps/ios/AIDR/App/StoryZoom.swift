import AIDRKit
import SwiftUI

extension EnvironmentValues {
  @Entry var storyZoom: Namespace.ID? = nil
}

enum StoryZoom {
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
  func storyZoomSource(id: String) -> some View { modifier(StoryZoomSource(id: id)) }
}
