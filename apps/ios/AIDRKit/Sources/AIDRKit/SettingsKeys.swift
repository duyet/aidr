import Foundation

public enum SettingsKey {
  public static let notifyEnabled = "aidr.notify.enabled"
  public static let notifyMinutes = "aidr.notify.minutes"
  public static let notifyDaily = "aidr.notify.daily"
  public static let notifyEditionReady = "aidr.notify.editionReady"
  public static let notifyTrending = "aidr.notify.trending"
  public static let notifyWeekly = "aidr.notify.weekly"
  public static let lastRefresh = "aidr.refresh.last"
  public static let paperCardDismissed = "aidr.paperCard.dismissed"
  public static let modelsFilter = "aidr.models.filter"
}

extension Lang {
  public var locale: Locale { Locale(identifier: self == .vi ? "vi_VN" : "en_US") }
}

public enum NotifyPrefs {
  public static let defaultMinutes = 7 * 60

  public static func clamp(_ minutes: Int) -> Int { min(max(minutes, 0), 24 * 60 - 1) }

  public static func enabled(_ defaults: UserDefaults = .standard) -> Bool {
    defaults.bool(forKey: SettingsKey.notifyEnabled)
  }

  public static func daily(_ defaults: UserDefaults = .standard) -> Bool { kind(SettingsKey.notifyDaily, defaults) }

  public static func editionReady(_ defaults: UserDefaults = .standard) -> Bool {
    daily(defaults) && kind(SettingsKey.notifyEditionReady, defaults)
  }

  public static func trending(_ defaults: UserDefaults = .standard) -> Bool { kind(SettingsKey.notifyTrending, defaults) }

  public static func weekly(_ defaults: UserDefaults = .standard) -> Bool { kind(SettingsKey.notifyWeekly, defaults) }

  private static func kind(_ key: String, _ defaults: UserDefaults) -> Bool {
    defaults.object(forKey: key) == nil ? true : defaults.bool(forKey: key)
  }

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
    return anyBanner ? min(hourly, preFire) : preFire
  }

  public static func minutes(_ defaults: UserDefaults = .standard) -> Int {
    guard let stored = defaults.object(forKey: SettingsKey.notifyMinutes) as? Int else { return defaultMinutes }
    return clamp(stored)
  }
}
