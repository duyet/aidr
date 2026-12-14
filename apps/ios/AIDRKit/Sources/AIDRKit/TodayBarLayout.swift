import Foundation

/// Where the Today bar's topic button gives way: on a window narrower than the narrowest iPhone (375 pt) the bar
/// has no room for the name, and an item squeezed that far loses its text and logo.
public enum TodayBarLayout {
  public static let narrowestFullWidth: CGFloat = 370

  public static func topicIsIconOnly(containerWidth: CGFloat) -> Bool {
    containerWidth > 0 && containerWidth < narrowestFullWidth
  }
}
