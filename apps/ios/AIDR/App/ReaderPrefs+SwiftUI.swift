import AIDRKit
import SwiftUI

extension ReaderAppearance {
  var colorScheme: ColorScheme? {
    switch self {
    case .system, .eink: nil
    case .light, .cream, .gray: .light
    case .dark, .black, .night: .dark
    }
  }
}

extension ReaderTextSize {
  var dynamicTypeRange: ClosedRange<DynamicTypeSize> {
    switch self {
    case .system: .xSmall ... .accessibility5
    case .small: .small ... .small
    case .medium: .medium ... .medium
    case .large: .large ... .large
    case .xLarge: .xLarge ... .xLarge
    case .xxLarge: .xxLarge ... .xxLarge
    case .xxxLarge: .xxxLarge ... .xxxLarge
    }
  }
}
