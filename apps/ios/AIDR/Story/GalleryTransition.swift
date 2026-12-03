import AIDRKit
import SwiftUI

/// The gallery grows out of the story's picture and shrinks back into it.
/// The hero is the source and the gallery the destination; both need the
/// page's namespace. With motion off, or no namespace, the cover just appears.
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
