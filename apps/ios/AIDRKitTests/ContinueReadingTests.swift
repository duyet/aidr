import AIDRKit
import Foundation
import Testing

struct ContinueReadingTests {
  let now = Date(timeIntervalSince1970: 2_000_000)

  /// The row offers a story the reader started and left: past 5%, not finished.
  @Test func aStoryLeftPartReadIsOffered() throws {
    var state = ContinueReading()
    state.record("abcdef0123", step: 6, at: now)
    let entry = try #require(state.candidate(now: now.addingTimeInterval(3600)))
    #expect(entry.id == "abcdef0123")
    #expect(entry.fraction == 0.3)
  }

  /// A glance (under 5%) never replaces the story left part-read.
  @Test func aGlanceDoesNotReplaceIt() {
    var state = ContinueReading()
    state.record("aaaaaaaa", step: 8, at: now)
    state.record("bbbbbbbb", step: 0, at: now.addingTimeInterval(60))
    #expect(state.candidate(now: now)?.id == "aaaaaaaa")
  }

  /// Read to the end, older than 7 days, or dismissed: no row. No nagging.
  @Test func finishedOldOrDismissedStoriesAreNotOffered() {
    var done = ContinueReading()
    done.record("aaaaaaaa", step: ContinueReading.doneStep, at: now)
    #expect(done.candidate(now: now) == nil)

    var old = ContinueReading()
    old.record("aaaaaaaa", step: 5, at: now)
    #expect(old.candidate(now: now.addingTimeInterval(8 * 86_400)) == nil)

    var closed = ContinueReading()
    closed.record("aaaaaaaa1234", step: 5, at: now)
    closed.dismiss("AAAAAAAA")
    #expect(closed.candidate(now: now) == nil, "dismissed by its 8-character key")
  }

  @Test func theStepIsTwentiethsOfTheScrollableHeight() {
    #expect(ContinueReading.step(offsetY: 0, contentHeight: 2000, containerHeight: 800) == 0)
    #expect(ContinueReading.step(offsetY: 600, contentHeight: 2000, containerHeight: 800) == 10)
    #expect(ContinueReading.step(offsetY: 5000, contentHeight: 2000, containerHeight: 800) == 20)
    #expect(ContinueReading.step(offsetY: 100, contentHeight: 700, containerHeight: 800) == 0, "a story that fits on screen")
  }

  @Test func itSurvivesARelaunch() throws {
    let defaults = try #require(UserDefaults(suiteName: "continue-" + UUID().uuidString))
    let store = ContinueReadingStore(defaults: defaults)
    var state = ContinueReading()
    state.record("aaaaaaaa", step: 4, at: now)
    state.dismiss("bbbbbbbb")
    store.save(state)
    #expect(store.load() == state)
  }
}
