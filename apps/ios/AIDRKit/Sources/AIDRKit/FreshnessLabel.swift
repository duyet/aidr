import Foundation

public enum FreshnessLabel {
  public static func line(
    updatedAt: Date?, offline: Bool, lang: Lang, now: Date = .now, timeZone: TimeZone = .current,
    hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String? {
    if offline { return offlineNote(savedAt: updatedAt, lang: lang, timeZone: timeZone, hour24: hour24) }
    guard let updatedAt else { return nil }
    let ago = age(of: updatedAt, lang: lang, now: now)
    return lang == .vi ? "Cập nhật \(ago)" : "Updated \(ago)"
  }

  public static func age(of date: Date, lang: Lang, now: Date = .now) -> String {
    if now.timeIntervalSince(date) < 60 { return lang == .vi ? "vừa xong" : "just now" }
    let formatter = RelativeDateTimeFormatter()
    formatter.locale = locale(lang)
    formatter.unitsStyle = lang == .vi ? .full : .short
    return formatter.localizedString(for: date, relativeTo: now)
  }

  public static func offlineBanner(savedAt: Date?, lang: Lang, now: Date = .now) -> String {
    let head = lang == .vi ? "Ngoại tuyến" : "Offline"
    guard let savedAt else { return head }
    let ago = age(of: savedAt, lang: lang, now: now)
    return lang == .vi ? "\(head) · Đã lưu \(ago)" : "\(head) · Saved \(ago)"
  }

  public static func offlineNote(
    savedAt: Date?, lang: Lang, timeZone: TimeZone = .current, hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String {
    let head = lang == .vi ? "Ngoại tuyến" : "Offline"
    guard let savedAt else { return head }
    let time = clock(savedAt, lang: lang, timeZone: timeZone, hour24: hour24)
    return lang == .vi ? "\(head) · bản lưu lúc \(time)" : "\(head) · saved \(time)"
  }

  public static func clock(
    _ date: Date, lang: Lang, timeZone: TimeZone = .current, hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale(lang)
    formatter.timeZone = timeZone
    formatter.dateFormat = hour24 ? "HH:mm" : "h:mm a"
    return formatter.string(from: date)
  }

  public static func deviceUses24Hour(_ locale: Locale = .autoupdatingCurrent) -> Bool {
    let format = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: locale) ?? "H"
    return !format.contains("a")
  }

  static func locale(_ lang: Lang) -> Locale { Locale(identifier: lang == .vi ? "vi_VN" : "en_US") }
}
