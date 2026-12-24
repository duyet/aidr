import UIKit

/// The device the reader is holding. iPhone UI tests keep the word "iPhone".
enum DeviceName {
  static var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
  static var en: String { isPad ? "iPad" : "iPhone" }
  static var enThis: String { "this \(en)" }
  static var viThis: String { "\(en) này" }
}
