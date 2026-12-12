import AIDRKit
import SwiftUI

enum GalleryTransition {
  static let id = "story-hero-picture"
}

extension View {
  @MainActor @ViewBuilder
  func galleryZoomSource(_ space: Namespace.ID?) -> some View {
    if let space {
      matchedTransitionSource(id: GalleryTransition.id, in: space)
    } else {
      self
    }
  }

  @MainActor @ViewBuilder
  func galleryZoomDestination(_ space: Namespace.ID?) -> some View {
    if let space, Motion.enabled {
      navigationTransition(.zoom(sourceID: GalleryTransition.id, in: space))
    } else {
      self
    }
  }
}
