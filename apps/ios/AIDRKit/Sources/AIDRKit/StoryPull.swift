import CoreGraphics

public enum StoryPull {
  public static let threshold: CGFloat = 90

  public static func overscroll(
    offsetY: CGFloat, contentHeight: CGFloat, containerHeight: CGFloat, topInset: CGFloat, bottomInset: CGFloat
  ) -> CGFloat {
    let top = -topInset
    if offsetY < top { return offsetY - top }
    let end = max(top, contentHeight + bottomInset - containerHeight)
    return max(0, offsetY - end)
  }

  public static func progress(_ overscroll: CGFloat) -> CGFloat {
    min(1, max(0, overscroll / threshold))
  }

  public static func opens(_ overscroll: CGFloat) -> Bool {
    overscroll >= threshold
  }
}
