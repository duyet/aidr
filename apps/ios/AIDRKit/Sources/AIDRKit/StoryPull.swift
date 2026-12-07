import CoreGraphics

/// The pull past the end of a story that opens the next one.
public enum StoryPull {
  /// How far past the end a release has to be. The bounce of an ordinary
  /// scroll to the end stays well short of it.
  public static let threshold: CGFloat = 90

  /// How far the story is scrolled past an edge: negative above the top,
  /// positive below the end, 0 in between. A story shorter than the screen
  /// ends where it starts.
  public static func overscroll(
    offsetY: CGFloat, contentHeight: CGFloat, containerHeight: CGFloat, topInset: CGFloat, bottomInset: CGFloat
  ) -> CGFloat {
    let top = -topInset
    if offsetY < top { return offsetY - top }
    let end = max(top, contentHeight + bottomInset - containerHeight)
    return max(0, offsetY - end)
  }

  /// 0 at the end of the story, 1 at the threshold and beyond.
  public static func progress(_ overscroll: CGFloat) -> CGFloat {
    min(1, max(0, overscroll / threshold))
  }

  /// True when letting go now opens the next story.
  public static func opens(_ overscroll: CGFloat) -> Bool {
    overscroll >= threshold
  }
}
