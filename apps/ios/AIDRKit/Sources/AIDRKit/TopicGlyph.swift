import Foundation

/// The SF Symbol a topic wears on a picture placeholder: the symbol of the
/// topic (`ReaderInterest`) whose categories include it, so a story and the
/// topic chip that covers it show the same icon.
public enum TopicGlyph {
  public static let fallback = "newspaper"

  /// Case and spaces do not matter; an unknown or missing category gets `fallback`.
  public static func symbol(forCategory category: String?) -> String {
    guard let key = Topic.canonical(category) else { return fallback }
    return ReaderInterest.allCases.first { $0.categories.contains(key) }?.symbol ?? fallback
  }
}
