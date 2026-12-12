import SwiftUI
import UIKit

/// Draws a live screen's view into an image of the size the reader sees,
/// at the screen's scale. Same `ImageRenderer` path as `ShareCardRenderer`.
@MainActor
public enum PageSnapshot {
  public static func render<Content: View>(_ content: Content, size: CGSize, scale: CGFloat) -> UIImage? {
    guard size.width > 0, size.height > 0 else { return nil }
    let renderer = ImageRenderer(content: content.frame(width: size.width, height: size.height))
    renderer.scale = scale
    renderer.proposedSize = ProposedViewSize(size)
    renderer.isOpaque = true
    return renderer.uiImage
  }
}
