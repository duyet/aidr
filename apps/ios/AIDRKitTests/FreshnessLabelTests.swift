import AIDRKit
import Foundation
import Testing

/// Every screen words its freshness the same way, and a saved copy says when
/// it was saved on the phone's own clock.
struct FreshnessLabelTests {
  let saved = Date(timeIntervalSince1970: 1_795_849_920)  // 07:12:00 UTC

  @Test func aMinuteOldCopyWasUpdatedJustNow() {
    let now = saved.addingTimeInterval(20)
    #expect(FreshnessLabel.line(updatedAt: saved, offline: false, lang: .en, now: now) == "Updated just now")
    #expect(FreshnessLabel.line(updatedAt: saved, offline: false, lang: .vi, now: now) == "Cập nhật vừa xong")
  }

  @Test func olderCopiesCountTheTimeInTheReadersLanguage() throws {
    let now = saved.addingTimeInterval(5 * 60)
    let en = try #require(FreshnessLabel.line(updatedAt: saved, offline: false, lang: .en, now: now))
    #expect(en.hasPrefix("Updated ") && en.contains("5"))
    let vi = try #require(FreshnessLabel.line(updatedAt: saved, offline: false, lang: .vi, now: now))
    #expect(vi.hasPrefix("Cập nhật ") && vi.contains("5") && vi.contains("phút"))
  }

  /// A minute timeline ticks at the minute boundary, which can be before a refresh that just landed.
  @Test func aTimeAHairInTheFutureStillReadsJustNow() {
    let now = saved.addingTimeInterval(-34)
    #expect(FreshnessLabel.line(updatedAt: saved, offline: false, lang: .en, now: now) == "Updated just now")
    #expect(FreshnessLabel.age(of: saved, lang: .en, now: now) == "just now")
    #expect(FreshnessLabel.age(of: saved, lang: .vi, now: now) == "vừa xong")
    #expect(FreshnessLabel.age(of: saved, lang: .en, now: saved) == "just now")
  }

  @Test func ageDropsTheUpdatedWord() {
    let ago = FreshnessLabel.age(of: saved, lang: .en, now: saved.addingTimeInterval(5 * 60))
    #expect(ago.contains("5") && !ago.hasPrefix("Updated"))
  }

  @Test func noTimeAndOnlineSaysNothing() {
    #expect(FreshnessLabel.line(updatedAt: nil, offline: false, lang: .en) == nil)
  }

  @Test func offlineNamesTheSaveTimeOnA24HourClock() {
    let now = saved.addingTimeInterval(3 * 3600)
    #expect(
      FreshnessLabel.line(updatedAt: saved, offline: true, lang: .vi, now: now, timeZone: .gmt, hour24: true)
        == "Ngoại tuyến · bản lưu lúc 07:12")
    #expect(
      FreshnessLabel.line(updatedAt: saved, offline: true, lang: .en, now: now, timeZone: .gmt, hour24: true)
        == "Offline · saved 07:12")
  }

  @Test func offlineFollowsATwelveHourPhone() {
    let en = FreshnessLabel.offlineNote(savedAt: saved, lang: .en, timeZone: .gmt, hour24: false)
    #expect(en.hasPrefix("Offline · saved 7:12"))
    #expect(en.contains("AM"))
    #expect(!en.contains("07:12"))
  }

  @Test func offlineWithNoSaveTimeSaysOffline() {
    #expect(FreshnessLabel.offlineNote(savedAt: nil, lang: .en) == "Offline")
    #expect(FreshnessLabel.offlineNote(savedAt: nil, lang: .vi) == "Ngoại tuyến")
    #expect(FreshnessLabel.line(updatedAt: nil, offline: true, lang: .vi) == "Ngoại tuyến")
  }

  /// Every tab shows the same offline line, in the reader's language only.
  @Test func theOfflineBannerSaysHowOldTheSavedCopyIs() {
    let now = Date(timeIntervalSince1970: 1_000_000)
    let saved = now.addingTimeInterval(-2 * 3600)
    let en = FreshnessLabel.offlineBanner(savedAt: saved, lang: .en, now: now)
    #expect(en.hasPrefix("Offline · Saved "))
    #expect(en.hasSuffix("ago"))
    let vi = FreshnessLabel.offlineBanner(savedAt: saved, lang: .vi, now: now)
    #expect(vi == "Ngoại tuyến · Đã lưu 2 giờ trước")
    #expect(FreshnessLabel.offlineBanner(savedAt: now, lang: .en, now: now) == "Offline · Saved just now")
    #expect(FreshnessLabel.offlineBanner(savedAt: nil, lang: .vi, now: now) == "Ngoại tuyến")
  }

  @Test func theHourCycleComesFromTheRegion() {
    #expect(FreshnessLabel.deviceUses24Hour(Locale(identifier: "en_GB")))
    #expect(!FreshnessLabel.deviceUses24Hour(Locale(identifier: "en_US")))
  }
}
