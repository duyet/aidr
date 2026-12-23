import Foundation

/// Every word the widget draws, in the language of its stories.
public enum WidgetWords {
  /// "T4 23" or "Wed 23": the day on a small widget.
  public static func shortDay(_ date: String, lang: Lang) -> String? {
    guard let value = EditionDate.parse(date) else { return nil }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .gmt
    let parts = calendar.dateComponents([.weekday, .day], from: value)
    guard let weekday = parts.weekday, let day = parts.day, (1...7).contains(weekday) else { return nil }
    let names = lang == .vi
      ? ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    return "\(names[weekday - 1]) \(day)"
  }

  /// "22/12" or "Dec 22".
  public static func dayAndMonth(_ date: String, lang: Lang) -> String? {
    EditionDate.parse(date).map { format($0, lang, .gmt) }
  }

  /// "Cập nhật 23:11" on the day it was updated. After that the copy is old, and the line says from when.
  public static func freshness(
    _ updatedAt: Date, now: Date, lang: Lang, timeZone: TimeZone = .current,
    hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String {
    let clock = FreshnessLabel.clock(updatedAt, lang: lang, timeZone: timeZone, hour24: hour24)
    if daysOld(updatedAt, now: now, timeZone: timeZone) <= 0 {
      return lang == .vi ? "Cập nhật \(clock)" : "Updated \(clock)"
    }
    return "\(saved(updatedAt, now: now, lang: lang, timeZone: timeZone)), \(clock)"
  }

  /// "Đã lưu hôm qua": the day an old copy is from, where the clock has no room.
  public static func saved(_ updatedAt: Date, now: Date, lang: Lang, timeZone: TimeZone = .current) -> String {
    let yesterday = daysOld(updatedAt, now: now, timeZone: timeZone) == 1
    if lang == .vi { return yesterday ? "Đã lưu hôm qua" : "Đã lưu \(format(updatedAt, lang, timeZone))" }
    return yesterday ? "Saved yesterday" : "Saved \(format(updatedAt, lang, timeZone))"
  }

  /// Whole calendar days between the update and now, in the reader's time zone.
  public static func daysOld(_ updatedAt: Date, now: Date, timeZone: TimeZone = .current) -> Int {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: updatedAt), to: calendar.startOfDay(for: now)
    ).day ?? 0
  }

  public static func count(_ count: Int, lang: Lang, today: Bool = false) -> String {
    if lang == .vi { return today ? "\(count) tin hôm nay" : "\(count) tin" }
    let noun = count == 1 ? "story" : "stories"
    return today ? "\(count) \(noun) today" : "\(count) \(noun)"
  }

  /// The word under the number in the round Lock Screen widget.
  public static func countNoun(_ count: Int, lang: Lang) -> String {
    lang == .vi ? "tin mới" : count == 1 ? "story" : "stories"
  }

  public static func title(_ timeline: TodayTimeline, lang: Lang) -> String {
    switch timeline {
    case .news: "AI;DR"
    // The app keeps this name in Vietnamese too.
    case .papers: "Paper of the day"
    case .models: lang == .vi ? "Model mới" : "New models"
    }
  }

  public static func open(_ lang: Lang) -> String {
    lang == .vi ? "Mở AI;DR để tải tin hôm nay" : "Open AI;DR to get today's stories"
  }

  public static func empty(_ lang: Lang) -> String { lang == .vi ? "Chưa có tin nào" : "Nothing saved yet" }

  public static func next(_ lang: Lang) -> String { lang == .vi ? "Tin tiếp theo" : "Next story" }

  private static func format(_ date: Date, _ lang: Lang, _ timeZone: TimeZone) -> String {
    let formatter = DateFormatter()
    formatter.locale = TodayFormat.locale(lang)
    formatter.timeZone = timeZone
    formatter.dateFormat = lang == .vi ? "d/M" : "MMM d"
    return formatter.string(from: date)
  }
}
