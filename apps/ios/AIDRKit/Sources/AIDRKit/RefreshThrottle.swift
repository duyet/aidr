import Foundation

/// Keeps foreground refreshes two minutes apart. Launch asks twice (the first task and the first
/// active phase), so a refresh still running counts. One that failed does not: the next time the
/// reader opens the app asks again.
@MainActor
public final class RefreshThrottle {
  static let interval: TimeInterval = 120

  private let defaults: UserDefaults
  private let now: () -> Date
  private var running: TimeInterval?

  public init(defaults: UserDefaults = .standard, now: @escaping () -> Date = { Date() }) {
    self.defaults = defaults
    self.now = now
  }

  public var isDue: Bool {
    let last = max(defaults.double(forKey: SettingsKey.lastRefresh), running ?? 0)
    return now().timeIntervalSince1970 - last > Self.interval
  }

  /// Runs `refresh` now, due or not. Only one that returns true holds the next one back after it ends.
  @discardableResult
  public func run(_ refresh: @MainActor () async -> Bool) async -> Bool {
    let start = now().timeIntervalSince1970
    running = start
    let succeeded = await refresh()
    if succeeded { defaults.set(start, forKey: SettingsKey.lastRefresh) }
    if running == start { running = nil }
    return succeeded
  }
}
