import Foundation

/// Where a digest bullet leads.
public enum DigestTarget: Equatable, Sendable {
  case story(id: String)
  /// The day page, yyyy-MM-dd.
  case day(date: String)
}

extension DigestRow {
  /// The story the bullet cites; a bullet that cites none opens its edition's day page.
  /// Nil only when it cites nothing and the edition has no date either.
  public func target(day: String?) -> DigestTarget? {
    if let itemId, !itemId.isEmpty { return .story(id: itemId) }
    guard let day, !day.isEmpty else { return nil }
    return .day(date: day)
  }
}
