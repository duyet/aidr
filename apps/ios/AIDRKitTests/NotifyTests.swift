import Foundation
import Testing
import UIKit
import UserNotifications
import os

@testable import AIDRKit

@MainActor
final class FakeCenter: NotificationCentering {
  var status: NotifyAuthorization = .authorized
  var grants = true
  private(set) var asked = 0
  private(set) var pending: [UNNotificationRequest] = []
  private(set) var added: [UNNotificationRequest] = []
  var beforeAdd: (@MainActor () async -> Void)?

  func authorization() async -> NotifyAuthorization { status }

  func requestAuthorization() async -> Bool {
    asked += 1
    status = grants ? .authorized : .denied
    return grants
  }

  func add(_ request: UNNotificationRequest) async throws {
    await beforeAdd?()
    added.append(request)
    pending.removeAll { $0.identifier == request.identifier }
    pending.append(request)
  }

  func removePending(_ identifiers: [String]) {
    pending.removeAll { identifiers.contains($0.identifier) }
  }
}

actor Gate {
  private var waiters: [CheckedContinuation<Void, Never>] = []
  private(set) var arrived = 0

  func wait() async {
    arrived += 1
    await withCheckedContinuation { waiters.append($0) }
  }

  func open() {
    for waiter in waiters { waiter.resume() }
    waiters = []
  }
}

actor URLLog {
  private(set) var urls: [URL] = []
  func add(_ url: URL) { urls.append(url) }
}

@MainActor
struct NotifyTests {
  static let calendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Ho_Chi_Minh")!
    return calendar
  }()

  static func date(_ hour: Int, _ minute: Int = 0) -> Date {
    calendar.date(from: DateComponents(year: 2026, month: 11, day: 28, hour: hour, minute: minute))!
  }

  nonisolated static func png(width: Int = 64, height: Int = 40) -> Data {
    let size = CGSize(width: width, height: height)
    return UIGraphicsImageRenderer(size: size).pngData { context in
      UIColor.systemYellow.setFill()
      context.fill(CGRect(origin: .zero, size: size))
    }
  }

  func scheduler(
    _ center: FakeCenter, now: Date = NotifyTests.date(6), defaults: UserDefaults = UserDefaults(suiteName: UUID().uuidString)!,
    fetch: @escaping NotifyScheduler.ImageFetch = { _ in NotifyTests.png() }
  ) -> NotifyScheduler {
    NotifyScheduler(center: center, fetchImage: fetch, now: { now }, calendar: Self.calendar, defaults: defaults)
  }

  func enabledDefaults() -> UserDefaults {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    defaults.set(true, forKey: SettingsKey.notifyEnabled)
    return defaults
  }

  static func stories(_ rows: [[String: Any]]) throws -> Feed {
    let data = try JSONSerialization.data(withJSONObject: ["days": [["date": "2026-11-30", "items": rows]]])
    return try APIClient.decode(Feed.self, from: data)
  }

  static func story(
    _ id: String, title: String = "", titleVi: String? = nil, summary: String? = nil, summaryVi: String? = nil,
    image: String? = nil
  ) -> [String: Any] {
    var object: [String: Any] = ["id": id, "title": title]
    if let titleVi { object["title_vi"] = titleVi }
    if let summary { object["summary"] = summary }
    if let summaryVi { object["summary_vi"] = summaryVi }
    if let image { object["image_url"] = image }
    return object
  }

  func day(_ request: UNNotificationRequest) throws -> DateComponents {
    let trigger = try #require(request.trigger as? UNCalendarNotificationTrigger)
    #expect(!trigger.repeats, "each request is one occurrence; a repeat would show a stale headline")
    return trigger.dateComponents
  }

  // MARK: The edition request

  @Test func vietnameseEditionRequestCarriesTheTopBullet() async throws {
    let feed = try Fixtures.feed()
    let tldr = try #require(feed.tldr)
    let top = try #require(Digest.bullets(tldr, lang: .vi).first)
    let center = FakeCenter()
    let log = URLLog()
    let image = Self.png()
    let sut = scheduler(center) { url in
      await log.add(url)
      return image
    }

    await sut.scheduleDaily(feed: feed, lang: .vi, minutes: 7 * 60)

    let request = try #require(center.pending.first { $0.identifier == "aidr.daily" }, "the edition request is missing")
    let at = try day(request)
    #expect([at.year, at.month, at.day, at.hour, at.minute] == [2026, 11, 28, 7, 0], "next 07:00 is later today")
    let content = request.content
    #expect(content.title == "AI;DR · Thứ Bảy 28/11")
    #expect(content.body == top.text)
    #expect(content.subtitle == "+ 7 tin nữa")
    #expect(content.threadIdentifier == "aidr.edition.2026-11-28")
    #expect(content.relevanceScore == NotifyContent.Relevance.dailyBrief)
    #expect(content.interruptionLevel == .active)
    #expect(content.userInfo["storyId"] as? String == top.itemIds.first)
    #expect(content.attachments.count == 1, "the banner thumbnail is missing")
    #expect(content.attachments.first?.type == "public.jpeg")
    let heroURL = try #require(top.imageUrl.flatMap(URL.init(string:)))
    #expect(await log.urls == [heroURL])
  }

  @Test func englishEditionUsesTheEnglishBullet() async throws {
    let feed = try Fixtures.feed()
    let top = try #require(Digest.bullets(feed.tldr, lang: .en).first)
    let center = FakeCenter()
    await scheduler(center).scheduleDaily(feed: feed, lang: .en, minutes: 7 * 60)
    let content = try #require(center.pending.first { $0.identifier == "aidr.daily" }).content
    #expect(content.title == "AI;DR · Saturday, Nov 28")
    #expect(content.body == top.text)
    #expect(content.subtitle == "+ 7 more stories")
  }

  @Test func timeAlreadyPassedTodayMeansTomorrow() async throws {
    let center = FakeCenter()
    await scheduler(center, now: Self.date(8)).scheduleDaily(feed: try Fixtures.feed(), lang: .en, minutes: 7 * 60)
    let first = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    let at = try day(first)
    #expect([at.month, at.day, at.hour, at.minute] == [11, 29, 7, 0])
  }

  @Test func chosenTimeIsUsed() async throws {
    let center = FakeCenter()
    await scheduler(center).scheduleDaily(feed: try Fixtures.feed(), lang: .en, minutes: 18 * 60 + 30)
    let first = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    let at = try day(first)
    #expect([at.day, at.hour, at.minute] == [28, 18, 30])
  }

  // MARK: Fallback days

  @Test func followingDaysSayOnlyThatTheEditionIsReady() async throws {
    let center = FakeCenter()
    await scheduler(center).scheduleDaily(feed: try Fixtures.feed(), lang: .vi, minutes: 7 * 60)
    #expect(center.pending.map(\.identifier).sorted() == NotifyScheduler.dailyIDs.sorted())
    let next = try #require(center.pending.first { $0.identifier == "aidr.daily.1" })
    #expect(next.content.title == "AI;DR · Chủ Nhật 29/11")
    #expect(next.content.body == "Bản tin AI;DR hôm nay đã sẵn sàng.")
    #expect(next.content.attachments.isEmpty)
    #expect(next.content.userInfo["storyId"] == nil)
    let at = try day(next)
    #expect(at.day == 29)
  }

  @Test func vietnameseNeverFallsBackToEnglishText() async throws {
    let english = #"{"text":"OpenAI ships a model","item_ids":["a"]}"#
    let feed = try APIClient.decode(
      Feed.self,
      from: Data(#"{"tldr":{"date":"2026-11-28","bullets_en":[\#(english),\#(english)],"bullets_vi":[\#(english),\#(english)]},"days":[]}"#.utf8))
    let center = FakeCenter()
    await scheduler(center).scheduleDaily(feed: feed, lang: .vi, minutes: 7 * 60)
    #expect(center.pending.count == 4)
    for request in center.pending {
      #expect(request.content.body == "Bản tin AI;DR hôm nay đã sẵn sàng.", "\(request.identifier) leaked English")
    }
  }

  // MARK: Failures and idempotence

  @Test func failedImageDownloadStillSchedulesWithoutPicture() async throws {
    struct Offline: Error {}
    let center = FakeCenter()
    await scheduler(center) { _ in throw Offline() }.scheduleDaily(feed: try Fixtures.feed(), lang: .en, minutes: 7 * 60)
    let request = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    #expect(request.content.attachments.isEmpty)
    #expect(!request.content.body.isEmpty)
  }

  @Test func undecodableImageIsSkipped() async throws {
    let center = FakeCenter()
    await scheduler(center) { _ in Data("not an image".utf8) }.scheduleDaily(feed: try Fixtures.feed(), lang: .en, minutes: 7 * 60)
    let first = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    #expect(first.content.attachments.isEmpty)
  }

  @Test func reschedulingReplacesInsteadOfStacking() async throws {
    let feed = try Fixtures.feed()
    let center = FakeCenter()
    let sut = scheduler(center)
    await sut.scheduleDaily(feed: feed, lang: .vi, minutes: 7 * 60)
    await sut.scheduleDaily(feed: feed, lang: .vi, minutes: 9 * 60)
    #expect(center.pending.count == 4)
    let first = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    let hour = try day(first).hour
    #expect(hour == 9)
  }

  @Test func aRefreshWithNothingNewDownloadsNoPictureAndReplacesNothing() async throws {
    let feed = try Fixtures.feed()
    let center = FakeCenter()
    let downloads = OSAllocatedUnfairLock(initialState: 0)
    let sut = scheduler(center, defaults: enabledDefaults()) { _ in
      downloads.withLock { $0 += 1 }
      return Self.png()
    }
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    #expect(downloads.withLock { $0 } == 1)
    #expect(center.added.count == 4)
    #expect(center.pending.count == 4)

    await sut.rescheduleIfEnabled(feed: feed, lang: .vi)
    #expect(center.added.count == 8, "the Vietnamese edition is new text")
    #expect(downloads.withLock { $0 } == 2)
  }

  @Test func turningTheDailyNotificationOffAndOnSchedulesItAgain() async throws {
    let feed = try Fixtures.feed()
    let center = FakeCenter()
    let sut = scheduler(center, defaults: enabledDefaults())
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    sut.cancelDaily()
    #expect(center.pending.isEmpty)
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    #expect(center.pending.count == 4, "the same edition after a cancel is not nothing new")
  }

  @Test func largeImagesAreScaledDownToJpeg() throws {
    let jpeg = try NotifyScheduler.jpegData(from: Self.png(width: 3000, height: 2000))
    let image = try #require(UIImage(data: jpeg))
    #expect(max(image.size.width, image.size.height) <= 1024)
    #expect(jpeg.starts(with: [0xFF, 0xD8]), "a JPEG, whatever the source format")
    #expect(throws: NotifyError.undecodableImage) { try NotifyScheduler.jpegData(from: Data("x".utf8)) }
  }

  // MARK: Races, staleness, timing

  @Test func turningTheSwitchOffDuringARefreshSticks() async throws {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    defaults.set(true, forKey: SettingsKey.notifyEnabled)
    let gate = Gate()
    let center = FakeCenter()
    let sut = scheduler(center, defaults: defaults) { _ in
      await gate.wait()
      return Self.png()
    }
    let feed = try Fixtures.feed()
    let refresh = Task { await sut.rescheduleIfEnabled(feed: feed, lang: .en) }
    while await gate.arrived == 0 { await Task.yield() }
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    sut.cancelDaily()
    await gate.open()
    await refresh.value
    #expect(center.pending.isEmpty, "the refresh finished after the reader turned the switch off")
  }

  @Test func theSwitchReadAfterTheDownloadStopsARefreshThatNeverSawCancel() async throws {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    defaults.set(true, forKey: SettingsKey.notifyEnabled)
    let gate = Gate()
    let center = FakeCenter()
    let sut = scheduler(center, defaults: defaults) { _ in
      await gate.wait()
      return Self.png()
    }
    let feed = try Fixtures.feed()
    let refresh = Task { await sut.rescheduleIfEnabled(feed: feed, lang: .en) }
    while await gate.arrived == 0 { await Task.yield() }
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    await gate.open()
    await refresh.value
    #expect(center.pending.isEmpty)
  }

  @Test func aNewScheduleReplacesOneStillDownloading() async throws {
    let feed = try Fixtures.feed()
    let gate = Gate()
    let calls = OSAllocatedUnfairLock(initialState: 0)
    let center = FakeCenter()
    let sut = scheduler(center) { _ in
      let n = calls.withLock { (count: inout Int) -> Int in
        count += 1
        return count
      }
      if n == 1 { await gate.wait() }
      return Self.png()
    }
    let first = Task { _ = await sut.scheduleDaily(feed: feed, lang: .vi, minutes: 7 * 60) }
    while await gate.arrived == 0 { await Task.yield() }
    await sut.scheduleDaily(feed: feed, lang: .vi, minutes: 9 * 60)
    await gate.open()
    await first.value  // the older run finishes last and must not win
    #expect(center.pending.count == 4)
    let head = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    let hour = try day(head).hour
    #expect(hour == 9)
  }

  @Test func everyMorningKeepsItsRequestWhileTheyAreReplaced() async throws {
    let feed = try Fixtures.feed()
    let center = FakeCenter()
    let sut = scheduler(center)
    await sut.scheduleDaily(feed: feed, lang: .en, minutes: 7 * 60)
    var pending: [Int] = []
    center.beforeAdd = { pending.append(center.pending.count) }
    await sut.scheduleDaily(feed: feed, lang: .en, minutes: 9 * 60)
    #expect(pending == [4, 4, 4, 4], "iOS can stop the app at any of these points")
  }

  @Test func aBackgroundTaskThatExpiresWhileReplacingLeavesFourNewRequests() async throws {
    let feed = try Fixtures.feed()
    let center = FakeCenter()
    let sut = scheduler(center)
    await sut.scheduleDaily(feed: feed, lang: .en, minutes: 7 * 60)
    let gate = Gate()
    center.beforeAdd = { if center.added.count == 5 { await gate.wait() } }
    let refresh = Task { _ = await sut.scheduleDaily(feed: feed, lang: .en, minutes: 9 * 60) }
    while await gate.arrived == 0 { await Task.yield() }
    refresh.cancel()
    await gate.open()
    await refresh.value
    #expect(center.pending.count == 4)
    #expect(try center.pending.map { try day($0).hour } == [9, 9, 9, 9], "a mix of old and new could ring twice in a day")
  }

  @Test func anEditionOlderThanTheFireDayIsNotPassedOffAsTheMorningNews() async throws {
    let feed = try Fixtures.feed()  // edition 2026-11-28
    let december = Self.calendar.date(from: DateComponents(year: 2026, month: 12, day: 1, hour: 6))!
    let center = FakeCenter()
    await scheduler(center, now: december).scheduleDaily(feed: feed, lang: .en, minutes: 7 * 60)
    let head = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    #expect(head.content.body == "Today's AI;DR is ready.", "a three-day-old headline is not the news")
    #expect(head.content.attachments.isEmpty)

    #expect(NotifyContent.isCurrent(editionDate: "2026-11-28", fire: Self.date(7), timeZone: Self.calendar.timeZone))
    let tomorrow = Self.calendar.date(byAdding: .day, value: 1, to: Self.date(7))!
    #expect(NotifyContent.isCurrent(editionDate: "2026-11-28", fire: tomorrow, timeZone: Self.calendar.timeZone))
    let dayAfter = Self.calendar.date(byAdding: .day, value: 2, to: Self.date(7))!
    #expect(!NotifyContent.isCurrent(editionDate: "2026-11-28", fire: dayAfter, timeZone: Self.calendar.timeZone))
  }

  @Test func backgroundRefreshIsAskedForShortlyBeforeTheNotification() {
    let cal = Self.calendar
    let daily = UserDefaults(suiteName: UUID().uuidString)!
    let evening = NotifyPrefs.earliestRefresh(
      now: Self.date(22), enabled: true, minutes: 7 * 60, calendar: cal, defaults: daily)
    let morning = cal.date(byAdding: .day, value: 1, to: Self.date(6, 30))!
    #expect(evening == morning)
    let late = NotifyPrefs.earliestRefresh(
      now: Self.date(6, 50), enabled: true, minutes: 7 * 60, calendar: cal, defaults: daily)
    #expect(late == Self.date(6, 50).addingTimeInterval(15 * 60))
    let banners = UserDefaults(suiteName: UUID().uuidString)!
    banners.set(true, forKey: SettingsKey.notifyEnabled)
    let hourly = NotifyPrefs.earliestRefresh(
      now: Self.date(22), enabled: false, minutes: 7 * 60, calendar: cal, defaults: banners)
    #expect(hourly == Self.date(23))
    let evening2 = NotifyPrefs.earliestRefresh(
      now: Self.date(22), enabled: true, minutes: 7 * 60, calendar: cal, defaults: banners)
    #expect(evening2 == Self.date(23))
    let nearFire = NotifyPrefs.earliestRefresh(
      now: Self.date(6, 50), enabled: true, minutes: 7 * 60, calendar: cal, defaults: banners)
    #expect(nearFire == Self.date(6, 50).addingTimeInterval(15 * 60))
    let silent = UserDefaults(suiteName: UUID().uuidString)!
    let off = NotifyPrefs.earliestRefresh(
      now: Self.date(22), enabled: false, minutes: 7 * 60, calendar: cal, defaults: silent)
    #expect(off == Self.date(22).addingTimeInterval(4 * 60 * 60))
  }

  // MARK: Permission and the switch

  @Test func rescheduleHonorsTheSwitchAndThePermission() async throws {
    let feed = try Fixtures.feed()
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    let center = FakeCenter()
    let sut = scheduler(center, defaults: defaults)

    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    #expect(center.pending.isEmpty, "switch is off")

    defaults.set(true, forKey: SettingsKey.notifyEnabled)
    center.status = .denied
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    #expect(center.pending.isEmpty, "the system denies notifications")

    center.status = .authorized
    defaults.set(8 * 60, forKey: SettingsKey.notifyMinutes)
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    #expect(center.pending.count == 4)
    let first = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    let hour = try day(first).hour
    #expect(hour == 8)

    sut.cancelDaily()
    #expect(center.pending.isEmpty)
  }

  @Test func aDailyTimeOutsideTheWindowWaitsUntilTheWindowOpens() async throws {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    defaults.set(NotifyHours.day.rawValue, forKey: SettingsKey.notifyHours)
    let center = FakeCenter()
    await scheduler(center, now: Self.date(6), defaults: defaults).scheduleDaily(feed: nil, lang: .en, minutes: 7 * 60)
    let head = try #require(center.pending.first { $0.identifier == "aidr.daily" })
    #expect(try day(head).hour == 9, "7:00 is before the day window, so the brief waits until 9:00")
  }

  @Test func timesFollowThePhonesClockAfterAFlight() async throws {
    let feed = try Fixtures.feed()  // edition 2026-11-28
    let defaults = enabledDefaults()
    defaults.set(NotifyHours.day.rawValue, forKey: SettingsKey.notifyHours)
    defaults.set("2026-11-27", forKey: NotifyMemory.editionKey(.en))
    let center = FakeCenter()
    let sut = scheduler(center, defaults: defaults)
    await sut.rescheduleIfEnabled(feed: feed, lang: .en)
    await sut.noteEditionReady(feed: feed, lang: .en)
    #expect(center.pending.count == 5, "four mornings, and a banner held until the window opens")
    for request in center.pending {
      let at = try day(request)
      #expect(at.hour == 9)
      #expect(at.timeZone == nil, "\(request.identifier) would ring at 9:00 in the city the reader left")
      #expect(at.calendar == nil, "a calendar carries a time zone of its own")
    }
  }

  @Test func theAppsSchedulerReadsTheCurrentTimeZoneNotTheOneAtLaunch() {
    #expect(NotifyScheduler.shared.calendar == .autoupdatingCurrent, "Calendar.current is a copy and is not equal to it")
  }

  @Test func permissionIsAskedOnlyWhenNotDeterminedYet() async {
    let center = FakeCenter()
    center.status = .notDetermined
    let sut = scheduler(center)
    #expect(await sut.enable())
    #expect(center.asked == 1)
    #expect(await sut.enable())
    #expect(center.asked == 1, "already authorized")

    let denied = FakeCenter()
    denied.status = .denied
    #expect(await scheduler(denied).enable() == false)
    #expect(denied.asked == 0, "the system alert only shows once; Settings is the way back")

    let refusing = FakeCenter()
    refusing.status = .notDetermined
    refusing.grants = false
    #expect(await scheduler(refusing).enable() == false)
  }

  @Test func testNotificationFiresSoonWithTheSameContent() async throws {
    let feed = try Fixtures.feed()
    let center = FakeCenter()
    #expect(await scheduler(center).sendTest(feed: feed, lang: .vi))
    let request = try #require(center.pending.first { $0.identifier == NotifyScheduler.testID })
    let trigger = try #require(request.trigger as? UNTimeIntervalNotificationTrigger)
    #expect(trigger.timeInterval <= 5)
    #expect(request.content.title == "AI;DR · Thứ Bảy 28/11")
    #expect(request.content.attachments.count == 1)

    let off = FakeCenter()
    off.status = .denied
    #expect(await scheduler(off).sendTest(feed: feed, lang: .vi) == false)
  }

  @Test func nothingInterruptsAReaderInTheAppButTheTest() {
    let push = "trending-f1a00001"  // the server's apns-collapse-id
    for id in NotifyScheduler.dailyIDs + [
      NotifyScheduler.editionReadyPrefix + "2026-11-28", NotifyScheduler.trendingPrefix + "a",
      NotifyScheduler.weeklyPrefix + "2026-W47", push,
    ] {
      #expect(NotifyScheduler.foregroundOptions(identifier: id) == [.list], "\(id): kept in Notification Center, no banner, no sound")
    }
    #expect(NotifyScheduler.foregroundOptions(identifier: NotifyScheduler.testID) == [.banner, .list, .sound])
  }

  // MARK: Pure helpers

  @Test func bodyIsPlainText() {
    #expect(
      NotifyContent.plainText("**Nvidia** rose [4.6%](https://x.test/a) on `GB10`\n  <b>news</b>")
        == "Nvidia rose 4.6% on GB10 news")
    #expect(NotifyContent.plainText("gpt_4 and 2*3 stay") == "gpt_4 and 2*3 stay")
  }

  @Test func tapCarriesTheStoryId() {
    #expect(NotifyContent.storyID(from: ["storyId": "abc"]) == "abc")
    #expect(NotifyContent.storyID(from: [:]) == nil)
    #expect(NotifyContent.storyID(from: ["storyId": 3]) == nil)
  }
}
