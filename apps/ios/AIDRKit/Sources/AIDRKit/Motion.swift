import SwiftUI
import UIKit

public enum Motion {
  @MainActor public static var enabled: Bool {
    ReaderStyle.current.animates && !UIAccessibility.isReduceMotionEnabled
  }

  @MainActor public static var spring: Animation? {
    enabled ? .spring(response: 0.4, dampingFraction: 0.82) : nil
  }

  @MainActor public static var quick: Animation? {
    enabled ? .snappy(duration: 0.28) : nil
  }

  @MainActor public static var fade: Animation? {
    enabled ? .easeOut(duration: 0.22) : nil
  }
}

public struct ReaderImageFilterModifier: ViewModifier {
  public init() {}

  public func body(content: Content) -> some View {
    switch ReaderStyle.current.imageFilter {
    case .none: content
    case .grayscale: content.grayscale(1).contrast(1.12)
    case .dim: content.brightness(-0.16).saturation(0.8)
    }
  }
}

extension View {
  public func readerImageFilter() -> some View { modifier(ReaderImageFilterModifier()) }
}
