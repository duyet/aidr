import Foundation

/// UserDefaults keys for what Settings owns beyond ReaderPrefs (those are one
/// JSON value under "aidr.prefs").
public enum SettingsKey {
  public static let notifyEnabled = "aidr.notify.enabled"
  /// Minutes after midnight, local time.
  public static let notifyMinutes = "aidr.notify.minutes"
  /// The kinds under the main switch. Absent means on.
  public static let notifyDaily = "aidr.notify.daily"
  public static let notifyEditionReady = "aidr.notify.editionReady"
  public static let notifyTrending = "aidr.notify.trending"
  public static let notifyWeekly = "aidr.notify.weekly"
  /// Seconds since the epoch of the last foreground refresh attempt.
  public static let lastRefresh = "aidr.refresh.last"
  /// The date (YYYY-MM-DD) of the paper whose card the reader closed on Today.
  public static let paperCardDismissed = "aidr.paperCard.dismissed"
}

extension Lang {
  public var locale: Locale { Locale(identifier: self == .vi ? "vi_VN" : "en_US") }
}

/// The notification switches and the daily time. `enabled` is the main switch;
/// the kinds below it default to on, so turning notifications on turns them all on.
public enum NotifyPrefs {
  public static let defaultMinutes = 7 * 60

  public static func clamp(_ minutes: Int) -> Int { min(max(minutes, 0), 24 * 60 - 1) }

  public static func enabled(_ defaults: UserDefaults = .standard) -> Bool {
    defaults.bool(forKey: SettingsKey.notifyEnabled)
  }

  /// The edition at the chosen time.
  public static func daily(_ defaults: UserDefaults = .standard) -> Bool { kind(SettingsKey.notifyDaily, defaults) }

  /// A banner as soon as a refresh finds a new edition. Part of the daily kind.
  public static func editionReady(_ defaults: UserDefaults = .standard) -> Bool {
    daily(defaults) && kind(SettingsKey.notifyEditionReady, defaults)
  }

  public static func trending(_ defaults: UserDefaults = .standard) -> Bool { kind(SettingsKey.notifyTrending, defaults) }

  public static func weekly(_ defaults: UserDefaults = .standard) -> Bool { kind(SettingsKey.notifyWeekly, defaults) }

  private static func kind(_ key: String, _ defaults: UserDefaults) -> Bool {
    defaults.object(forKey: key) == nil ? true : defaults.bool(forKey: key)
  }

  /// The earliest start to ask iOS for the next background refresh. With the
  /// notification on it is 30 minutes before the next fire, so the headline is
  /// that morning's edition, but never sooner than 15 minutes from now (and no
  /// later than the hourly time while a trending or weekly banner may come). With it
  /// off the refresh keeps the saved edition warm, hourly while a trending or
  /// weekly banner may still come from it, every 4 hours when no kind is on.
  public static func earliestRefresh(
    now: Date, enabled: Bool, minutes: Int, calendar: Calendar = .current, defaults: UserDefaults = .standard
  ) -> Date {
    let anyBanner = Self.enabled(defaults) && (trending(defaults) || weekly(defaults))
    let hourly = now.addingTimeInterval(anyBanner ? 60 * 60 : 4 * 60 * 60)
    guard enabled else { return hourly }
    let clamped = clamp(minutes)
    let time = DateComponents(hour: clamped / 60, minute: clamped % 60, second: 0)
    guard let fire = calendar.nextDate(after: now, matching: time, matchingPolicy: .nextTime) else { return hourly }
    let preFire = max(now.addingTimeInterval(15 * 60), fire.addingTimeInterval(-30 * 60))
    // A trending or weekly banner needs a refresh in the day too, not only before the daily fire.
    return anyBanner ? min(hourly, preFire) : preFire
  }

  public static func minutes(_ defaults: UserDefaults = .standard) -> Int {
    guard let stored = defaults.object(forKey: SettingsKey.notifyMinutes) as? Int else { return defaultMinutes }
    return clamp(stored)
  }
}
