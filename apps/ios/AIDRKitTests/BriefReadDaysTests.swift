import AIDRKit
import Foundation
import Testing

struct BriefReadDaysTests {
  @Test func countsTheDaysReadInTheLastWeek() {
    let days = BriefReadDays(days: ["2026-11-21", "2026-11-23", "2026-11-26", "2026-11-28"])
    // The week ending 2026-11-28 starts on the 22nd, so the 21st is out.
    #expect(days.count(endingOn: "2026-11-28") == 3)
  }

  @Test func aMissedDayCostsNothing() {
    let days = BriefReadDays(days: ["2026-11-24", "2026-11-25", "2026-11-27"])
    #expect(days.count(endingOn: "2026-11-28") == 3)
    #expect(days.count(endingOn: "2026-12-04") == 0)
  }

  @Test func finishingTwiceInADayCountsOnce() {
    var days = BriefReadDays()
    days.recordFinished(on: "2026-11-28")
    days.recordFinished(on: "2026-11-28")
    #expect(days.count(endingOn: "2026-11-28") == 1)
    #expect(days.days.count == 1)
  }

  @Test func weekEndsToday() {
    let days = BriefReadDays(days: ["2026-11-27", "2026-11-28"])
    let week = days.week(endingOn: "2026-11-28")
    #expect(week.map(\.key) == ["2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"])
    #expect(week.map(\.done) == [false, false, false, false, false, true, true])
    // 2026-11-28 is a Saturday.
    #expect(week.last?.weekday == 7)
  }

  @Test func theWeekCrossesMonthAndYearEnds() {
    let days = BriefReadDays(days: ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"])
    #expect(days.count(endingOn: "2027-01-02") == 4)
    let leap = BriefReadDays(days: ["2028-02-28", "2028-02-29", "2028-03-01"])
    #expect(leap.count(endingOn: "2028-03-01") == 3)
  }

  @Test func dayKeyIsTheLocalCalendarDay() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Ho_Chi_Minh")!
    // 2026-11-28 18:30 UTC is already the 29th in Vietnam.
    let late = Date(timeIntervalSince1970: 1_795_890_600)
    #expect(BriefReadDays.key(for: late, calendar: calendar) == "2026-11-29")
  }

  @Test func storeKeepsTheDaysAcrossLaunches() throws {
    let suite = "brief-read-days-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = BriefReadDaysStore(defaults: defaults)
    #expect(store.load().days.isEmpty)
    var days = BriefReadDays()
    days.recordFinished(on: "2026-11-27")
    days.recordFinished(on: "2026-11-28")
    store.save(days)
    #expect(BriefReadDaysStore(defaults: defaults).load() == days)
  }
}
