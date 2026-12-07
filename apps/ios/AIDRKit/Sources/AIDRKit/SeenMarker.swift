import Foundation
import os

/// Lets the server count daily and monthly active readers and new installs
/// without any identifier. On the first request of a new UTC day the app adds
/// `X-AIDR-Seen`: `d` (first open today), `dm` (also first this month) or `n`
/// (first ever, which counts as both). Every other request carries nothing.
///
/// The only state is three values in UserDefaults: the last day and month it
/// announced (`yyyy-MM-dd`, `yyyy-MM`, UTC) and whether it ever did. There is no
/// UUID, no device id and no time finer than the day. A day is stored only
/// after the server answered, so a failed request is announced again.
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
  /// A mark is in flight: the requests an open sends together must not each
  /// carry it, or one open would count many times.
  private let inFlight = OSAllocatedUnfairLock(initialState: false)

  public init(defaults: UserDefaults = .standard, now: @escaping @Sendable () -> Date = { Date() }) {
    self.defaults = defaults
    self.now = now
  }

  /// The mark this request should carry, or nil when today is already
  /// announced or another request holds it. Call `confirm` after a good answer
  /// or `release` after a bad one.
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

  /// The server answered: today is announced.
  public func confirm() {
    let (day, month) = Self.stamps(now())
    defaults.set(day, forKey: Self.dayKey)
    defaults.set(month, forKey: Self.monthKey)
    defaults.set(true, forKey: Self.everKey)
    inFlight.withLock { $0 = false }
  }

  /// The request failed: keep nothing, so the next request tries again.
  public func release() {
    inFlight.withLock { $0 = false }
  }

  /// The UTC day and month, like `2026-12-07` and `2026-12`. UTC, so the server's day and the app's agree.
  static func stamps(_ date: Date) -> (day: String, month: String) {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    let month = String(format: "%04d-%02d", parts.year!, parts.month!)
    return (month + String(format: "-%02d", parts.day!), month)
  }
}
