import AIDRKit
import Foundation
import Testing

struct SettingsTests {
  @Test func notifyDefaultsToSevenInTheMorningAndOff() {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    #expect(NotifyPrefs.enabled(defaults) == false)
    #expect(NotifyPrefs.minutes(defaults) == 420)
    defaults.set(0, forKey: SettingsKey.notifyMinutes)
    #expect(NotifyPrefs.minutes(defaults) == 0, "midnight is a valid time, not 'unset'")
    defaults.set(99_999, forKey: SettingsKey.notifyMinutes)
    #expect(NotifyPrefs.minutes(defaults) == 1439)
  }

  @Test func aWindowWaitsUntilItOpensAndSkipsTheWeekend() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Ho_Chi_Minh")!
    func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
      calendar.date(from: DateComponents(year: 2026, month: 11, day: day, hour: hour, minute: minute))!
    }
    let saturday = at(28, 6)  // 2026-11-28 is a Saturday
    let day = NotifyWindow(hours: .day)
    #expect(!day.allows(saturday, calendar: calendar))
    #expect(day.allows(at(28, 9), calendar: calendar))
    #expect(!day.allows(at(28, 21), calendar: calendar), "the end minute is quiet")
    #expect(calendar.component(.hour, from: day.nextOpen(onOrAfter: saturday, calendar: calendar)) == 9)

    let weekdays = NotifyWindow(hours: .anytime, weekdaysOnly: true)
    let monday = weekdays.nextOpen(onOrAfter: saturday, calendar: calendar)
    #expect(calendar.component(.weekday, from: monday) == 2, "Monday")
    #expect(calendar.component(.hour, from: monday) == 0)

    let night = NotifyWindow(hours: .custom, customStart: 21 * 60, customEnd: 7 * 60)
    #expect(night.allows(at(27, 23), calendar: calendar))
    #expect(night.allows(at(27, 6), calendar: calendar))
    #expect(!night.allows(at(27, 12), calendar: calendar))
    let evening = night.nextOpen(onOrAfter: at(27, 12), calendar: calendar)
    #expect(calendar.component(.hour, from: evening) == 21)
    #expect(calendar.component(.day, from: evening) == 27)
  }

  @Test func prefetchWarmsTheImagesTodayAsksFor() throws {
    let feed = try Fixtures.feed()
    for lang in [Lang.en, .vi] {
      let urls = RefreshJob.prefetchURLs(feed, lang: lang)
      let thumbs = ThumbURL.digest(feed, lang: lang)
      var seen = Set<URL>()
      let expected = thumbs.sorted { $0.key < $1.key }.prefix(16).map(\.value).filter { seen.insert($0).inserted }
      #expect(urls.count <= 16)
      #expect(!urls.isEmpty)
      #expect(urls == expected, "same URLs, same order, no repeats")
      #expect(urls.allSatisfy { $0.path().hasPrefix("/api/thumb/") }, "a refresh never calls a publisher's host")
    }
  }
}
