import Foundation

public enum DigestTarget: Equatable, Sendable {
  case story(id: String)
  case day(date: String)
}

extension DigestRow {
  public func target(day: String?) -> DigestTarget? {
    if let itemId, !itemId.isEmpty { return .story(id: itemId) }
    guard let day, !day.isEmpty else { return nil }
    return .day(date: day)
  }
}
