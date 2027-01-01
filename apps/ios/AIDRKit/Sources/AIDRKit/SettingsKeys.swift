import Foundation

public enum SettingsKey {
  public static let notifyEnabled = "aidr.notify.enabled"
  public static let notifyMinutes = "aidr.notify.minutes"
  public static let notifyDaily = "aidr.notify.daily"
  public static let notifyEditionReady = "aidr.notify.editionReady"
  public static let notifyTrending = "aidr.notify.trending"
  public static let notifyWeekly = "aidr.notify.weekly"
  public static let notifyHours = "aidr.notify.hours"
  public static let notifyWindowStart = "aidr.notify.windowStart"
  public static let notifyWindowEnd = "aidr.notify.windowEnd"
  public static let notifyWeekdays = "aidr.notify.weekdays"
  public static let lastRefresh = "aidr.refresh.last"
  public static let paperCardDismissed = "aidr.paperCard.dismissed"
  /// Today news layout: `automatic`, `list` or `grid`. This device only, not the synced prefs.
  public static let feedStyle = "aidr.feed.style"
  public static let paperPDFScrolls = "aidr.paperPDF.scrolls"
  public static let modelsFilter = "aidr.models.filter"
  /// `PushRegistrar`: the server holds, or may hold, a registration for this iPhone.
  public static let pushRegistered = "aidr.push.registered"
  /// A hash of the last registration the server confirmed, never the token itself.
  public static let pushFingerprint = "aidr.push.fingerprint"
  public static let pushSentAt = "aidr.push.sentAt"
  /// Comma list of the kinds the server said it pushes here.
  public static let pushSending = "aidr.push.sending"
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

/// When banners may arrive. A missing key is any time, every day.
public enum NotifyHours: String, Sendable, Equatable, CaseIterable {
  case anytime
  case morning
  case day
  case evening
  case custom
}

public struct NotifyWindow: Sendable, Equatable {
  public static let defaultCustomStart = 9 * 60
  public static let defaultCustomEnd = 21 * 60

  public var hours: NotifyHours
  public var customStart: Int
  public var customEnd: Int
  public var weekdaysOnly: Bool

  public init(
    hours: NotifyHours = .anytime, customStart: Int = defaultCustomStart, customEnd: Int = defaultCustomEnd,
    weekdaysOnly: Bool = false
  ) {
    self.hours = hours
    self.customStart = customStart
    self.customEnd = customEnd
    self.weekdaysOnly = weekdaysOnly
  }

  /// `nil` is every hour. A custom start that equals the end is every hour too.
  public var bounds: (start: Int, end: Int)? {
    switch hours {
    case .anytime:
      return nil
    case .morning:
      return (7 * 60, 12 * 60)
    case .day:
      return (9 * 60, 21 * 60)
    case .evening:
      return (17 * 60, 22 * 60)
    case .custom:
      let start = NotifyPrefs.clamp(customStart)
      let end = NotifyPrefs.clamp(customEnd)
      return start == end ? nil : (start, end)
    }
  }

  public static func read(_ defaults: UserDefaults) -> NotifyWindow {
    let hours = defaults.string(forKey: SettingsKey.notifyHours).flatMap(NotifyHours.init(rawValue:)) ?? .anytime
    let start = defaults.object(forKey: SettingsKey.notifyWindowStart) as? Int ?? defaultCustomStart
    let end = defaults.object(forKey: SettingsKey.notifyWindowEnd) as? Int ?? defaultCustomEnd
    return NotifyWindow(
      hours: hours, customStart: start, customEnd: end, weekdaysOnly: defaults.bool(forKey: SettingsKey.notifyWeekdays))
  }

  public func allows(_ date: Date, calendar: Calendar) -> Bool {
    if weekdaysOnly, calendar.isDateInWeekend(date) { return false }
    return isOpen(Self.minute(date, calendar: calendar))
  }

  /// Whether a banner may arrive at this minute of a day that is not silent.
  public func isOpen(_ minute: Int) -> Bool {
    guard let bounds else { return true }
    if bounds.start < bounds.end { return minute >= bounds.start && minute < bounds.end }
    return minute >= bounds.start || minute < bounds.end
  }

  /// The next moment a banner may arrive, or `date` when it already may.
  public func nextOpen(onOrAfter date: Date, calendar: Calendar) -> Date {
    if allows(date, calendar: calendar) { return date }
    var cursor = date
    for _ in 0..<10 {
      if let later = openLaterToday(cursor, calendar: calendar), later >= date, allows(later, calendar: calendar) {
        return later
      }
      guard let nextDay = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: cursor)),
        let candidate = Self.date(minutes: bounds?.start ?? 0, on: nextDay, calendar: calendar)
      else { return date }
      if allows(candidate, calendar: calendar) { return candidate }
      cursor = candidate
    }
    return date
  }

  private func openLaterToday(_ date: Date, calendar: Calendar) -> Date? {
    guard !weekdaysOnly || !calendar.isDateInWeekend(date) else { return nil }
    guard let bounds else { return nil }
    let minute = Self.minute(date, calendar: calendar)
    if bounds.start < bounds.end {
      guard minute < bounds.start else { return nil }
      return Self.date(minutes: bounds.start, on: date, calendar: calendar)
    }
    guard minute >= bounds.end, minute < bounds.start else { return nil }
    return Self.date(minutes: bounds.start, on: date, calendar: calendar)
  }

  private static func minute(_ date: Date, calendar: Calendar) -> Int {
    let parts = calendar.dateComponents([.hour, .minute], from: date)
    return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
  }

  static func date(minutes: Int, on day: Date, calendar: Calendar) -> Date? {
    calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: day)
  }
}

/// One day of notifications in minutes from midnight, for the bar in Settings.
public struct NotifyDay: Sendable, Equatable {
  public static let length = 24 * 60

  /// Hours when nothing arrives.
  public let quiet: [Range<Int>]
  /// When the daily edition arrives: its own time, or when the window opens.
  public let daily: Int?
  /// An example. Trending stories come when there is news.
  public let trending: Int?

  public init(window: NotifyWindow, daily minutes: Int?, trending: Bool) {
    if let bounds = window.bounds {
      quiet = (bounds.start < bounds.end ? [0..<bounds.start, bounds.end..<Self.length] : [bounds.end..<bounds.start])
        .filter { !$0.isEmpty }
    } else {
      quiet = []
    }
    let daily = minutes.map(NotifyPrefs.clamp).map { window.isOpen($0) ? $0 : window.bounds?.start ?? $0 }
    self.daily = daily
    guard trending else {
      self.trending = nil
      return
    }
    let start = window.bounds?.start ?? 0
    let span = window.bounds.map { ($0.end - $0.start + Self.length) % Self.length } ?? Self.length
    let tries = [13 * 60, 16 * 60, 10 * 60, start + span / 2, start + span * 3 / 4].map { $0 % Self.length }
    self.trending = tries.first { minute in
      window.isOpen(minute) && daily.map { abs($0 - minute) >= 90 } ?? true
    } ?? tries[3]
  }
}
