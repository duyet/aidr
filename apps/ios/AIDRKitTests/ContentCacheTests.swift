import AIDRKit
import Foundation
import Testing

struct ContentCacheTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "content-" + UUID().uuidString)
  let id64 = "138a03cde6a5655d284787a812f1aee86afbc3cdfbacf15b361c0c50ea8a18c2"

  static func at(_ date: String, hours: Double = 0) -> Date {
    Date(timeIntervalSince1970: TimeInterval(ArchiveCalendar.epochDay(date)! * 86_400 - 7 * 3600) + hours * 3600)
  }

  // MARK: Storage

  @Test func aBodyAndItsMetaComeBackExactly() throws {
    let cache = ContentCache(directory: dir)
    #expect(cache.read(.feed) == nil)
    // Clock dates, not whole seconds: a fetch compares the fetchedAt it returned
    // with the one read back later, so sub-second digits must survive.
    let now = Date()
    let meta = ContentMeta(fetchedAt: now, validatedAt: now.addingTimeInterval(60.123_456), etag: "W/\"abc\"", provisional: true)
    let body = Data("{\"a\":1}\nsecond line\n".utf8)  // a body may contain newlines
    try cache.write(body, meta: meta, for: .week("2026-W47"))
    let entry = try #require(ContentCache(directory: dir).read(.week("2026-W47")))
    #expect(entry.data == body)
    #expect(entry.meta == meta)
  }

  /// Stored content lists what is saved: a 304 marker next to a story is not a second story.
  @Test func theInventoryCountsEachKindOnce() throws {
    let cache = ContentCache(directory: dir)
    #expect(cache.inventory() == ContentInventory())
    let meta = ContentMeta(fetchedAt: Date())
    try cache.write(Data("f".utf8), meta: meta, for: .feed)
    try cache.write(Data("s".utf8), meta: meta, for: .story(id64))
    try cache.write(Data("t".utf8), meta: meta, for: .story("abcdef01"))
    try cache.write(Data("d".utf8), meta: meta, for: .day("2026-12-01", .en))
    try cache.write(Data("d".utf8), meta: meta, for: .day("2026-12-01", .vi))
    try cache.write(Data("w".utf8), meta: meta, for: .week("2026-W49"))
    cache.touch(.story(id64), validatedAt: Date())
    #expect(cache.inventory() == ContentInventory(hasFeed: true, stories: 2, days: 2, weeks: 1, months: 0))
  }

  @Test func anUnreadableFileIsAMissAndIsRemoved() throws {
    let cache = ContentCache(directory: dir)
    try cache.write(Data("x".utf8), meta: ContentMeta(fetchedAt: Date()), for: .month("2026-11"))
    let url = try #require(cache.fileURL(.month("2026-11")))
    try Data("no newline, no meta".utf8).write(to: url)
    #expect(cache.read(.month("2026-11")) == nil)
    #expect(!FileManager.default.fileExists(atPath: url.path(percentEncoded: false)))
  }

  @Test func anOlderSchemaIsDropped() throws {
    let cache = ContentCache(directory: dir)
    try cache.write(Data("x".utf8), meta: ContentMeta(fetchedAt: Date(), schema: 0), for: .feed)
    #expect(cache.read(.feed) == nil)
  }

  @Test func eightAndSixtyFourCharacterIdsAreOneStory() throws {
    let cache = ContentCache(directory: dir)
    try cache.write(Data("s".utf8), meta: ContentMeta(fetchedAt: Date()), for: .story(id64))
    #expect(cache.read(.story(String(id64.prefix(8))))?.data == Data("s".utf8))
    #expect(cache.fileURL(.story(id64)) == cache.fileURL(.story(String(id64.prefix(8)))))
  }

  @Test func eachLanguageHasItsOwnDayFile() throws {
    let cache = ContentCache(directory: dir)
    try cache.write(Data("vi".utf8), meta: ContentMeta(fetchedAt: Date()), for: .day("2026-11-20", .vi))
    #expect(cache.read(.day("2026-11-20", .en)) == nil, "nothing falls back across languages")
    #expect(cache.read(.day("2026-11-20", .vi))?.data == Data("vi".utf8))
  }

  @Test func namesThatCouldLeaveTheFolderAreRefused() throws {
    let cache = ContentCache(directory: dir)
    for key in [ContentKey.story("../escape"), .story(""), .day("a/b", .en), .week("a.b"), .month("")] {
      #expect(cache.fileURL(key) == nil)
      #expect(cache.read(key) == nil)
      #expect(throws: CocoaError.self) { try cache.write(Data(), meta: ContentMeta(fetchedAt: Date()), for: key) }
    }
  }

  @Test func touchKeepsTheBodyAndMovesOnlyTheCheckTime() throws {
    let cache = ContentCache(directory: dir)
    let fetched = Date(timeIntervalSince1970: 1_795_800_000)
    try cache.write(Data("body".utf8), meta: ContentMeta(fetchedAt: fetched, etag: "e"), for: .feed)
    let later = fetched.addingTimeInterval(300)
    cache.touch(.feed, validatedAt: later)
    let entry = try #require(cache.read(.feed))
    #expect(entry.data == Data("body".utf8))
    #expect(entry.meta.fetchedAt == fetched)
    #expect(entry.meta.validatedAt == later)
    #expect(entry.meta.etag == "e")
  }

  @Test func theFolderIsLeftOutOfBackups() throws {
    let cache = ContentCache(directory: dir)
    try cache.write(Data("x".utf8), meta: ContentMeta(fetchedAt: Date()), for: .feed)
    let values = try dir.resourceValues(forKeys: [.isExcludedFromBackupKey])
    #expect(values.isExcludedFromBackup == true, "regenerable data must not fill the reader's iCloud backup")
  }

  @Test func sizeCountsEveryFileAndClearRemovesThem() throws {
    let cache = ContentCache(directory: dir)
    #expect(cache.size() == 0)
    try cache.write(Data(count: 1000), meta: ContentMeta(fetchedAt: Date()), for: .feed)
    try cache.write(Data(count: 500), meta: ContentMeta(fetchedAt: Date()), for: .story(id64))
    #expect(cache.size() >= 1500)
    cache.clear()
    #expect(cache.size() == 0)
    #expect(cache.read(.feed) == nil)
    try cache.write(Data("again".utf8), meta: ContentMeta(fetchedAt: Date()), for: .feed)
    #expect(cache.read(.feed) != nil, "the cache works after a clear")
  }

  // MARK: Eviction

  private func ageStories(_ cache: ContentCache, _ names: [(String, TimeInterval)]) throws {
    for (name, secondsAgo) in names {
      let url = try #require(cache.fileURL(.story(name)))
      try FileManager.default.setAttributes(
        [.modificationDate: Date().addingTimeInterval(-secondsAgo)], ofItemAtPath: url.path(percentEncoded: false))
    }
  }

  @Test func theOldestStoriesGoFirstAndTheFeedStays() throws {
    let cache = ContentCache(directory: dir)
    let meta = ContentMeta(fetchedAt: Date())
    try cache.write(Data(count: 5000), meta: meta, for: .feed)
    for name in ["aaaaaaaa", "bbbbbbbb", "cccccccc"] { try cache.write(Data(count: 600), meta: meta, for: .story(name)) }
    try ageStories(cache, [("aaaaaaaa", 300), ("bbbbbbbb", 200), ("cccccccc", 100)])
    ContentCache(directory: dir, evictableLimit: 1500).evict()
    #expect(cache.read(.story("aaaaaaaa")) == nil)
    #expect(cache.read(.story("bbbbbbbb")) != nil)
    #expect(cache.read(.story("cccccccc")) != nil)
    #expect(cache.read(.feed) != nil, "the feed is never evicted, whatever its size")
  }

  @Test func readingAStoryCountsAsUsingIt() throws {
    let cache = ContentCache(directory: dir)
    let meta = ContentMeta(fetchedAt: Date())
    for name in ["aaaaaaaa", "bbbbbbbb"] { try cache.write(Data(count: 600), meta: meta, for: .story(name)) }
    try ageStories(cache, [("aaaaaaaa", 300), ("bbbbbbbb", 200)])
    #expect(cache.read(.story("aaaaaaaa")) != nil)  // the older one is read again
    ContentCache(directory: dir, evictableLimit: 1000).evict()
    #expect(cache.read(.story("aaaaaaaa")) != nil)
    #expect(cache.read(.story("bbbbbbbb")) == nil)
  }

  @Test func writingPastTheLimitEvictsByItself() throws {
    let cache = ContentCache(directory: dir, evictableLimit: 1000)
    let meta = ContentMeta(fetchedAt: Date())
    for name in ["aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd"] {
      try cache.write(Data(count: 600), meta: meta, for: .story(name))
      try ageStories(cache, [(name, 0)])
    }
    let kept = ["aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd"].filter { cache.read(.story($0)) != nil }
    #expect(kept.count == 1)
  }

  @Test func aWriteScansTheFoldersOnlyOnceTheEstimatePassesTheLimit() throws {
    let cache = ContentCache(directory: dir, evictableLimit: 10_000)
    let meta = ContentMeta(fetchedAt: Date())
    try cache.write(Data(count: 100), meta: meta, for: .story("aaaaaaaa"))
    // Two files of about 200 bytes pass a limit of 300 only when the second write scans.
    try ageStories(cache, [("aaaaaaaa", 300)])
    let probe = ContentCache(directory: dir, evictableLimit: 300)
    try probe.write(Data(count: 100), meta: meta, for: .story("bbbbbbbb"))
    #expect(probe.read(.story("aaaaaaaa")) == nil, "the estimate passed the limit, so the oldest story went")
    #expect(probe.read(.story("bbbbbbbb")) != nil)
  }

  @Test func aReadOfARecentlyUsedFileDoesNotTouchItsDate() throws {
    let cache = ContentCache(directory: dir)
    try cache.write(Data(count: 10), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    let url = try #require(cache.fileURL(.story("aaaaaaaa")))
    let stamp = Date().addingTimeInterval(-20)
    try FileManager.default.setAttributes([.modificationDate: stamp], ofItemAtPath: url.path(percentEncoded: false))
    _ = cache.read(.story("aaaaaaaa"))
    let after = try FileManager.default.attributesOfItem(atPath: url.path(percentEncoded: false))[.modificationDate] as? Date
    #expect(after == stamp)
  }

  // MARK: Freshness (one rule per kind)

  @Test func theFeedIsFreshForTwoMinutes() {
    let now = Self.at("2026-11-28", hours: 12)
    func state(_ age: TimeInterval) -> Freshness {
      ContentKey.feed.freshness(ContentMeta(fetchedAt: now.addingTimeInterval(-3600), validatedAt: now.addingTimeInterval(-age)), now: now)
    }
    #expect(state(119) == .fresh)
    #expect(state(121) == .stale)
  }

  @Test func aStoryIsFreshForTenMinutes() {
    let now = Self.at("2026-11-28", hours: 12)
    #expect(ContentKey.story("abc").freshness(ContentMeta(fetchedAt: now.addingTimeInterval(-599)), now: now) == .fresh)
    #expect(ContentKey.story("abc").freshness(ContentMeta(fetchedAt: now.addingTimeInterval(-601)), now: now) == .stale)
  }

  @Test func aDayFetchedBeforeItSettledIsNeverFinal() {
    let key = ContentKey.day("2026-11-24", .en)
    let late = Self.at("2026-12-05")
    #expect(key.freshness(ContentMeta(fetchedAt: Self.at("2026-11-27", hours: 12)), now: late) == .stale)
    #expect(key.freshness(ContentMeta(fetchedAt: Self.at("2026-11-28", hours: 1)), now: late) == .final)
  }

  @Test func aWeekIsFinalOnlyAsAnIssueFetchedAfterItSettled() {
    let key = ContentKey.week("2026-W47")  // settles at the start of 2026-11-30
    let late = Self.at("2026-12-05")
    #expect(key.freshness(ContentMeta(fetchedAt: Self.at("2026-11-20"), provisional: true), now: late) == .stale)
    #expect(key.freshness(ContentMeta(fetchedAt: Self.at("2026-11-25")), now: late) == .stale)
    #expect(key.freshness(ContentMeta(fetchedAt: Self.at("2026-12-01")), now: late) == .final)
    #expect(key.freshness(ContentMeta(fetchedAt: Self.at("2026-12-01"), provisional: true), now: late) == .stale)
  }

  @Test func aMonthIsFinalOnceFetchedAfterItsLastDaySettled() {
    let now = Self.at("2026-11-28", hours: 12)
    let october = ContentKey.month("2026-10")  // 31 Oct settles at the start of 4 Nov
    #expect(october.freshness(ContentMeta(fetchedAt: Self.at("2026-10-31", hours: 12)), now: now) == .stale)
    #expect(october.freshness(ContentMeta(fetchedAt: Self.at("2026-11-10")), now: now) == .final)
    let current = ContentKey.month("2026-11")
    #expect(current.freshness(ContentMeta(fetchedAt: now.addingTimeInterval(-3600), validatedAt: now.addingTimeInterval(-120)), now: now) == .fresh)
    #expect(current.freshness(ContentMeta(fetchedAt: now.addingTimeInterval(-3600), validatedAt: now.addingTimeInterval(-360)), now: now) == .stale)
  }
}
