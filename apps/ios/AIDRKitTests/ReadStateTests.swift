import AIDRKit
import Foundation
import Testing

struct ReadStateTests {
  static let now = Date(timeIntervalSince1970: 1_795_000_000)
  static let fullId = "33e680266da2c6f92b13e47e83378de34c33252292cc849152c1563253534a5c"

  /// Today's feed names a story by its full id, an older Feed day by its first
  /// 8 characters. Read on one surface must count on the other.
  @Test func aFullIdAndItsShortIdAreTheSameStory() {
    var state = ReadState()
    state.record(Self.fullId, at: Self.now)
    #expect(state.contains("33e68026"))
    #expect(state.contains("33E68026"))
    #expect(state.ids == ["33e68026"])
    var short = ReadState()
    short.record("33e68026", at: Self.now)
    #expect(short.contains(Self.fullId))
  }

  @Test func readingAgainKeepsTheFirstTime() {
    var state = ReadState()
    state.record("aaaaaaaa", at: Self.now)
    state.record("aaaaaaaa", at: Self.now.addingTimeInterval(3600))
    #expect(state.stamps["aaaaaaaa"] == Self.now.timeIntervalSince1970)
  }

  @Test func anEmptyIdIsNeverRead() {
    var state = ReadState()
    state.record("  ", at: Self.now)
    #expect(state.stamps.isEmpty)
    #expect(!state.contains(""))
  }

  /// A story read 14 days ago comes back; one read yesterday stays hidden.
  @Test func storiesReadMoreThan14DaysAgoArePruned() {
    let day: TimeInterval = 24 * 60 * 60
    var state = ReadState(stamps: [
      "old00000": Self.now.timeIntervalSince1970 - 15 * day,
      "edge0000": Self.now.timeIntervalSince1970 - 14 * day,
      "new00000": Self.now.timeIntervalSince1970 - day,
    ])
    state.prune(now: Self.now)
    #expect(state.ids == ["edge0000", "new00000"])
  }

  @Test func theNewestStoriesSurviveTheCap() {
    var state = ReadState()
    for index in 0..<(ReadState.cap + 25) {
      state.record(String(format: "%08x", index), at: Self.now.addingTimeInterval(TimeInterval(index)))
    }
    state.prune(now: Self.now.addingTimeInterval(TimeInterval(ReadState.cap + 25)))
    #expect(state.stamps.count == ReadState.cap)
    #expect(!state.contains(String(format: "%08x", 0)))
    #expect(state.contains(String(format: "%08x", ReadState.cap + 24)))
  }

  @Test func storeKeepsReadStoriesAndTheSwitchAcrossLaunches() throws {
    let suite = "read-state-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = ReadStateStore(defaults: defaults)
    #expect(store.load(now: Self.now).ids.isEmpty)
    #expect(store.showRead == false, "the Feed hides read stories by default")
    var state = ReadState()
    state.record(Self.fullId, at: Self.now)
    store.save(state, now: Self.now)
    store.showRead = true
    let again = ReadStateStore(defaults: defaults)
    #expect(again.load(now: Self.now) == state)
    #expect(again.showRead)
    // Two weeks and a day later the story has aged out.
    #expect(again.load(now: Self.now.addingTimeInterval(15 * 24 * 60 * 60)).ids.isEmpty)
    again.clear()
    #expect(again.load(now: Self.now).ids.isEmpty)
    #expect(again.showRead == false)
  }
}
