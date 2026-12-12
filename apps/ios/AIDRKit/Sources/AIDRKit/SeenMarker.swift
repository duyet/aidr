import Foundation
import os

public final class SeenMarker: @unchecked Sendable {
  public enum Mark: String, Sendable, Equatable {
    case day = "d"
    case month = "dm"
    case first = "n"
  }

  public static let headerName = "X-AIDR-Seen"
  public static let shared = SeenMarker()

  public static let dayKey = "aidr.seen.day"
  public static let monthKey = "aidr.seen.month"
  public static let everKey = "aidr.seen.ever"

  private let defaults: UserDefaults
  private let now: @Sendable () -> Date
  private let inFlight = OSAllocatedUnfairLock(initialState: false)

  public init(defaults: UserDefaults = .standard, now: @escaping @Sendable () -> Date = { Date() }) {
    self.defaults = defaults
    self.now = now
  }

  public func claim() -> Mark? {
    let (day, month) = Self.stamps(now())
    guard defaults.string(forKey: Self.dayKey) != day else { return nil }
    let taken = inFlight.withLock { held -> Bool in
      if held { return false }
      held = true
      return true
    }
    guard taken else { return nil }
    if !defaults.bool(forKey: Self.everKey) { return .first }
    return defaults.string(forKey: Self.monthKey) == month ? .day : .month
  }

  public func confirm() {
    let (day, month) = Self.stamps(now())
    defaults.set(day, forKey: Self.dayKey)
    defaults.set(month, forKey: Self.monthKey)
    defaults.set(true, forKey: Self.everKey)
    inFlight.withLock { $0 = false }
  }

  public func release() {
    inFlight.withLock { $0 = false }
  }

  static func stamps(_ date: Date) -> (day: String, month: String) {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    let month = String(format: "%04d-%02d", parts.year!, parts.month!)
    return (month + String(format: "-%02d", parts.day!), month)
  }
}
