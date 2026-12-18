import Foundation

public enum RowActivation {
  /// A press this long is the context menu. The row must not open.
  public static let menuHold: TimeInterval = 0.45

  public static func opens(held: TimeInterval) -> Bool {
    held >= 0 && held < menuHold
  }
}
