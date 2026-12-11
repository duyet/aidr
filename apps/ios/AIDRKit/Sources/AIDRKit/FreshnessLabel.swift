import Foundation

/// The one freshness line every screen shows: "Updated 5 min. ago", or on a
/// saved copy "Offline · saved 07:12". The clock follows the phone's 12 or 24
/// hour setting.
public enum FreshnessLabel {
  /// "Updated just now" under a minute, then "Updated 5 min. ago" /
  /// "Cập nhật 5 phút trước". Offline, the saved copy's clock instead. Nil
  /// when there is no time to say and the copy is not offline.
  public static func line(
    updatedAt: Date?, offline: Bool, lang: Lang, now: Date = .now, timeZone: TimeZone = .current,
    hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String? {
    if offline { return offlineNote(savedAt: updatedAt, lang: lang, timeZone: timeZone, hour24: hour24) }
    guard let updatedAt else { return nil }
    let ago = age(of: updatedAt, lang: lang, now: now)
    return lang == .vi ? "Cập nhật \(ago)" : "Updated \(ago)"
  }

  /// "just now" / "vừa xong" under a minute, and for a time a hair after `now` (a minute
  /// timeline ticks at the minute boundary, before a refresh that just landed);
  /// then "5 min. ago" / "5 phút trước".
  public static func age(of date: Date, lang: Lang, now: Date = .now) -> String {
    if now.timeIntervalSince(date) < 60 { return lang == .vi ? "vừa xong" : "just now" }
    let formatter = RelativeDateTimeFormatter()
    formatter.locale = locale(lang)
    formatter.unitsStyle = lang == .vi ? .full : .short
    return formatter.localizedString(for: date, relativeTo: now)
  }

  /// The one offline line every tab shows (DESIGN.md §2.8): "Offline · Saved
  /// 2 hr. ago" / "Ngoại tuyến · Đã lưu 2 giờ trước", or the first word alone
  /// when the save time is unknown.
  public static func offlineBanner(savedAt: Date?, lang: Lang, now: Date = .now) -> String {
    let head = lang == .vi ? "Ngoại tuyến" : "Offline"
    guard let savedAt else { return head }
    let ago = age(of: savedAt, lang: lang, now: now)
    return lang == .vi ? "\(head) · Đã lưu \(ago)" : "\(head) · Saved \(ago)"
  }

  /// "Ngoại tuyến · bản lưu lúc 07:12" / "Offline · saved 7:12 AM", or the
  /// first word alone when the save time is unknown.
  public static func offlineNote(
    savedAt: Date?, lang: Lang, timeZone: TimeZone = .current, hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String {
    let head = lang == .vi ? "Ngoại tuyến" : "Offline"
    guard let savedAt else { return head }
    let time = clock(savedAt, lang: lang, timeZone: timeZone, hour24: hour24)
    return lang == .vi ? "\(head) · bản lưu lúc \(time)" : "\(head) · saved \(time)"
  }

  /// "07:12" on a 24 hour phone, "7:12 AM" (or "7:12 SA") on a 12 hour one.
  public static func clock(
    _ date: Date, lang: Lang, timeZone: TimeZone = .current, hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale(lang)
    formatter.timeZone = timeZone
    formatter.dateFormat = hour24 ? "HH:mm" : "h:mm a"
    return formatter.string(from: date)
  }

  /// The phone's 12 or 24 hour setting, which the region and the
  /// "24-Hour Time" switch decide together.
  public static func deviceUses24Hour(_ locale: Locale = .autoupdatingCurrent) -> Bool {
    let format = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: locale) ?? "H"
    return !format.contains("a")
  }

  static func locale(_ lang: Lang) -> Locale { Locale(identifier: lang == .vi ? "vi_VN" : "en_US") }
}
