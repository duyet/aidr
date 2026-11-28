import Foundation

/// UserDefaults keys for what Settings owns beyond ReaderPrefs (those are one
/// JSON value under "aidr.prefs").
public enum SettingsKey {
  public static let notifyEnabled = "aidr.notify.enabled"
  /// Minutes after midnight, local time.
  public static let notifyMinutes = "aidr.notify.minutes"
  /// Seconds since the epoch of the last foreground refresh attempt.
  public static let lastRefresh = "aidr.refresh.last"
}

extension Lang {
  public var locale: Locale { Locale(identifier: self == .vi ? "vi_VN" : "en_US") }
}

/// The daily notification's switch and time.
public enum NotifyPrefs {
  public static let defaultMinutes = 7 * 60

  public static func clamp(_ minutes: Int) -> Int { min(max(minutes, 0), 24 * 60 - 1) }

  public static func enabled(_ defaults: UserDefaults = .standard) -> Bool {
    defaults.bool(forKey: SettingsKey.notifyEnabled)
  }

  /// The earliest start to ask iOS for the next background refresh. With the
  /// notification on it is 30 minutes before the next fire, so the headline is
  /// that morning's edition, but never sooner than 15 minutes from now. With it
  /// off the refresh only keeps the saved edition warm, hourly.
  public static func earliestRefresh(
    now: Date, enabled: Bool, minutes: Int, calendar: Calendar = .current
  ) -> Date {
    let hourly = now.addingTimeInterval(60 * 60)
    guard enabled else { return hourly }
    let clamped = clamp(minutes)
    let time = DateComponents(hour: clamped / 60, minute: clamped % 60, second: 0)
    guard let fire = calendar.nextDate(after: now, matching: time, matchingPolicy: .nextTime) else { return hourly }
    return max(now.addingTimeInterval(15 * 60), fire.addingTimeInterval(-30 * 60))
  }

  public static func minutes(_ defaults: UserDefaults = .standard) -> Int {
    guard let stored = defaults.object(forKey: SettingsKey.notifyMinutes) as? Int else { return defaultMinutes }
    return clamp(stored)
  }
}
