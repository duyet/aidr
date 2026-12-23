import Foundation

public enum ArchiveCalendar {
  public static let firstDate = "2026-08-15"
  public static let firstMonth = "2026-08"
  public static let firstWeek = "2026-W40"
  public static let settleDays = 3

  static let audienceOffset: TimeInterval = 7 * 3600
  static let secondsPerDay: TimeInterval = 86_400

  // MARK: Days

  public static func today(_ now: Date = Date()) -> String {
    string(epochDay: Int(floor((now.timeIntervalSince1970 + audienceOffset) / secondsPerDay)))
  }

  static func gregorian() -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .gmt
    return calendar
  }

  public static func epochDay(_ date: String) -> Int? {
    let bits = date.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 3, date.split(separator: "-").count == 3 else { return nil }
    let calendar = gregorian()
    guard let value = calendar.date(from: DateComponents(year: bits[0], month: bits[1], day: bits[2]))
    else { return nil }
    let back = calendar.dateComponents([.year, .month, .day], from: value)
    guard back.year == bits[0], back.month == bits[1], back.day == bits[2] else { return nil }
    return Int(floor(value.timeIntervalSince1970 / secondsPerDay))
  }

  public static func string(epochDay: Int) -> String {
    let value = Date(timeIntervalSince1970: TimeInterval(epochDay) * secondsPerDay)
    let parts = gregorian().dateComponents([.year, .month, .day], from: value)
    return String(format: "%04d-%02d-%02d", parts.year ?? 1970, parts.month ?? 1, parts.day ?? 1)
  }

  static func weekdayIndex(epochDay: Int) -> Int { ((epochDay % 7) + 7 + 3) % 7 }

  public static func weekdayMon0(_ date: String) -> Int? {
    guard let day = epochDay(date) else { return nil }
    return weekdayIndex(epochDay: day)
  }

  public static func addDays(_ date: String, _ delta: Int) -> String? {
    epochDay(date).map { string(epochDay: $0 + delta) }
  }

  static func instant(epochDay: Int) -> Date {
    Date(timeIntervalSince1970: TimeInterval(epochDay) * secondsPerDay - audienceOffset)
  }

  public static func settleInstant(day date: String) -> Date? {
    epochDay(date).map { instant(epochDay: $0 + settleDays + 1) }
  }

  public static func isFinalDay(_ date: String, fetchedAt: Date?) -> Bool {
    guard let fetchedAt, let edge = settleInstant(day: date) else { return false }
    return fetchedAt >= edge
  }

  public static func settleInstant(week: String) -> Date? {
    guard let monday = weekDates(week)?.first, let day = epochDay(monday) else { return nil }
    return instant(epochDay: day + 14)
  }

  public static func isFinalWeek(_ week: String, fetchedAt: Date?, provisional: Bool) -> Bool {
    guard !provisional, let fetchedAt, let edge = settleInstant(week: week) else { return false }
    return fetchedAt >= edge
  }

  public static func isArchiveDate(_ date: String, today: String) -> Bool {
    date >= firstDate && date <= today
  }

  // MARK: Weeks

  public static func isoWeek(ofDate date: String) -> String? {
    guard let day = epochDay(date) else { return nil }
    let thursday = day - weekdayIndex(epochDay: day) + 3
    let year = Int(string(epochDay: thursday).prefix(4)) ?? 1970
    guard let jan1 = epochDay(String(format: "%04d-01-01", year)) else { return nil }
    return String(format: "%04d-W%02d", year, (thursday - jan1) / 7 + 1)
  }

  public static func weekDates(_ week: String) -> [String]? {
    let bits = week.components(separatedBy: "-W")
    guard bits.count == 2, bits[0].count == 4, bits[1].count == 2,
      let year = Int(bits[0]), let number = Int(bits[1]), (1...53).contains(number),
      let jan4 = epochDay(String(format: "%04d-01-04", year))
    else { return nil }
    let monday = jan4 - weekdayIndex(epochDay: jan4) + (number - 1) * 7
    let dates = (0..<7).map { string(epochDay: monday + $0) }
    return isoWeek(ofDate: dates[0]) == week ? dates : nil
  }

  public static func weekBounds(_ week: String) -> (start: String, end: String)? {
    guard let dates = weekDates(week) else { return nil }
    return (dates[0], dates[6])
  }

  static func weeksBetween(_ a: String, _ b: String) -> Int? {
    guard let da = weekDates(a)?.first, let db = weekDates(b)?.first,
      let ea = epochDay(da), let eb = epochDay(db)
    else { return nil }
    return (eb - ea) / 7
  }

  public static func issue(_ week: String) -> Int? {
    guard let diff = weeksBetween(firstWeek, week), diff >= 0 else { return nil }
    return diff + 1
  }

  public static func shiftWeek(_ week: String, _ delta: Int) -> String? {
    guard let monday = weekDates(week)?.first, let day = epochDay(monday) else { return nil }
    return isoWeek(ofDate: string(epochDay: day + delta * 7))
  }

  public static func lastClosedWeek(today: String) -> String? {
    addDays(today, -7).flatMap { isoWeek(ofDate: $0) }
  }

  public static func openWeek(today: String) -> String? {
    guard let week = isoWeek(ofDate: today), issue(week) != nil else { return nil }
    return week
  }

  public static func weeks(today: String) -> [String] {
    var out: [String] = []
    if let open = openWeek(today: today) { out.append(open) }
    var cursor = lastClosedWeek(today: today)
    while let week = cursor, issue(week) != nil, out.count < 520 {
      out.append(week)
      cursor = shiftWeek(week, -1)
    }
    return out
  }

  public static func isLinkedWeek(_ week: String, today: String) -> Bool {
    guard issue(week) != nil, let current = isoWeek(ofDate: today) else { return false }
    return week <= current
  }

  // MARK: Months

  public static func month(of date: String) -> String { String(date.prefix(7)) }

  public static func shiftMonth(_ month: String, _ delta: Int) -> String? {
    let bits = month.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 2, (1...12).contains(bits[1]) else { return nil }
    let index = bits[0] * 12 + (bits[1] - 1) + delta
    return String(format: "%04d-%02d", index / 12, index % 12 + 1)
  }

  public static func daysInMonth(_ month: String) -> Int? {
    guard let next = shiftMonth(month, 1), let a = epochDay(month + "-01"), let b = epochDay(next + "-01")
    else { return nil }
    return b - a
  }

  public static func monthDates(_ month: String) -> [String] {
    guard let count = daysInMonth(month) else { return [] }
    return (1...count).map { "\(month)-" + String(format: "%02d", $0) }
  }

  public static func monthRows(_ month: String) -> [[String?]] {
    guard let lead = weekdayMon0(month + "-01") else { return [] }
    var cells: [String?] = Array(repeating: nil, count: lead) + monthDates(month).map { Optional($0) }
    while cells.count % 7 != 0 { cells.append(nil) }
    return stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<($0 + 7)]) }
  }

  public static func visibleRows(month: String, today: String) -> [[String?]] {
    let rows = monthRows(month)
    guard month == Self.month(of: today) else { return rows }
    guard let last = rows.firstIndex(where: { $0.contains(today) }) else { return rows }
    return Array(rows[...last])
  }

  public static func heatLevel(count: Int, max: Int) -> Int {
    if count <= 0 || max <= 0 { return 0 }
    let ratio = Double(count) / Double(max)
    if ratio > 0.75 { return 4 }
    if ratio > 0.5 { return 3 }
    if ratio > 0.25 { return 2 }
    return 1
  }

  // MARK: Labels

  static let monthShortEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  static let monthLongEn = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
    "November", "December",
  ]
  static let weekdayLongEn = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
  static let weekdayLongVi = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"]
  static let weekdayShortEn = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
  static let weekdayShortVi = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]

  public static func monthTitle(_ month: String, lang: Lang) -> String {
    let bits = month.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 2, (1...12).contains(bits[1]) else { return month }
    return lang == .vi ? "Tháng \(bits[1]), \(bits[0])" : "\(monthLongEn[bits[1] - 1]) \(bits[0])"
  }

  public static func weekdayInitials(lang: Lang) -> [String] {
    lang == .vi ? weekdayShortVi : ["M", "T", "W", "T", "F", "S", "S"]
  }

  public static func weekdayShort(_ date: String, lang: Lang) -> String {
    guard let index = weekdayMon0(date) else { return "" }
    return (lang == .vi ? weekdayShortVi : weekdayShortEn)[index]
  }

  public static func dayLong(_ date: String, lang: Lang) -> String {
    let bits = date.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 3, (1...12).contains(bits[1]), let index = weekdayMon0(date) else { return date }
    if lang == .vi { return "\(weekdayLongVi[index]), \(bits[2]) tháng \(bits[1])" }
    return "\(weekdayLongEn[index]), \(monthShortEn[bits[1] - 1]) \(bits[2])"
  }

  /// The heading over a selected day: "Monday, November 30", "Thứ Hai, 30 tháng 11".
  public static func dayHeading(_ date: String, lang: Lang) -> String {
    let bits = date.split(separator: "-").compactMap { Int($0) }
    guard bits.count == 3, (1...12).contains(bits[1]), let index = weekdayMon0(date) else { return date }
    if lang == .vi { return "\(weekdayLongVi[index]), \(bits[2]) tháng \(bits[1])" }
    return "\(weekdayLongEn[index]), \(monthLongEn[bits[1] - 1]) \(bits[2])"
  }

  /// The link after a day's top stories: "All 118", "Tất cả 118".
  public static func allLabel(_ count: Int, lang: Lang) -> String {
    lang == .vi ? "Tất cả \(count)" : "All \(count)"
  }

  /// "Research · marketbrief.now": the topic and the source, whichever the story has.
  public static func topicSourceLine(topic: String?, source: String?) -> String? {
    let parts = [topic, source].compactMap { $0 }.filter { !$0.isEmpty }
    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }

  public static func storiesLabel(_ count: Int, lang: Lang) -> String {
    if lang == .vi { return "\(count) tin" }
    return count == 1 ? "1 story" : "\(count) stories"
  }

  public static func issueLabel(_ issue: Int, lang: Lang) -> String {
    lang == .vi ? "Số \(issue)" : "No. \(issue)"
  }

  public static func weekNumber(_ week: String) -> String {
    week.components(separatedBy: "-").last ?? week
  }

  public static func weekTitle(_ week: String, lang: Lang) -> String {
    guard let number = Int(weekNumber(week).dropFirst()) else { return week }
    return lang == .vi ? "Tuần \(number)" : "Week \(number)"
  }

  public static func weekRange(_ week: String, lang: Lang) -> String? {
    guard let bounds = weekBounds(week) else { return nil }
    let s = bounds.start.split(separator: "-").compactMap { Int($0) }
    let e = bounds.end.split(separator: "-").compactMap { Int($0) }
    guard s.count == 3, e.count == 3 else { return nil }
    let (sy, sm, sd) = (s[0], s[1], s[2])
    let (ey, em, ed) = (e[0], e[1], e[2])
    if lang == .vi {
      return sm == em ? "\(sd) – \(ed) tháng \(em), \(ey)" : "\(sd)/\(sm) – \(ed)/\(em), \(ey)"
    }
    let start = monthShortEn[sm - 1]
    let end = monthShortEn[em - 1]
    if sy != ey { return "\(start) \(sd), \(sy) – \(end) \(ed), \(ey)" }
    return sm == em ? "\(start) \(sd) – \(ed), \(ey)" : "\(start) \(sd) – \(end) \(ed), \(ey)"
  }
}
