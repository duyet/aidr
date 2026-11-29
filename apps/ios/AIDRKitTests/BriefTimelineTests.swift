import AIDRKit
import Foundation
import Testing

/// A source with scripted days: what the phone has saved, what the network
/// answers, and the days it fails on.
actor FakeBriefSource: BriefDaySource {
  var saved: [String: BriefDayData] = [:]
  var network: [String: BriefDayData] = [:]
  var failing: Set<String> = []
  /// Dates that fail on the first read only.
  var failingOnce: Set<String> = []
  var stories: [String: Item] = [:]
  private(set) var fetched: [String] = []

  func save(_ day: BriefDayData) { saved[day.day.date] = day }
  func serve(_ day: BriefDayData) { network[day.day.date] = day }
  func fail(_ date: String) { failing.insert(date) }
  func failOnce(_ date: String) { failingOnce.insert(date) }
  func recover(_ date: String) { failing.remove(date) }
  func know(_ id: String, _ item: Item) { stories[id] = item }

  func cached(_ date: String) async -> BriefDayData? { saved[date] }

  func fetch(_ date: String) async throws -> BriefDayData? {
    fetched.append(date)
    if failing.contains(date) { throw APIError.http(status: 503) }
    if failingOnce.remove(date) != nil { throw APIError.http(status: 503) }
    return network[date]
  }

  func cachedItems(_ ids: [String]) async -> [String: Item] { [:] }

  func items(_ ids: [String]) async -> [String: Item] {
    stories.filter { ids.contains($0.key) }
  }
}

@MainActor
struct BriefTimelineTests {
  func make(_ source: FakeBriefSource, first: String = "2026-08-15") -> BriefTimeline {
    BriefTimeline(lang: .en, source: source, firstDate: first, retryDelay: .milliseconds(20))
  }

  func until(_ what: String = "", _ condition: @MainActor () -> Bool) async -> Bool {
    for _ in 0..<300 {
      if condition() { return true }
      try? await Task.sleep(for: .milliseconds(10))
    }
    return condition()
  }

  @Test func walksBackOneDayAheadOfTheReader() async {
    let source = FakeBriefSource()
    for date in ["2026-11-27", "2026-11-26", "2026-11-25"] { await source.serve(BriefDayFixture.day(date)) }
    let timeline = make(source)
    timeline.start(after: "2026-11-28")
    #expect(await until { timeline.sections.count == 1 })
    #expect(timeline.sections.map(\.date) == ["2026-11-27"])
    #expect(timeline.tail == .loading)
    // The reader is still on today: nothing more is fetched.
    try? await Task.sleep(for: .milliseconds(80))
    #expect(await source.fetched == ["2026-11-27"])

    timeline.arrived(on: "2026-11-27")
    #expect(await until { timeline.sections.count == 2 })
    #expect(timeline.sections.map(\.date) == ["2026-11-27", "2026-11-26"], "newest first")
  }

  @Test func skipsDaysWithoutAnEditionOrADigest() async {
    let source = FakeBriefSource()
    await source.serve(BriefDayFixture.day("2026-11-26", bullets: 0))
    await source.serve(BriefDayFixture.day("2026-11-24"))
    let timeline = make(source)
    timeline.start(after: "2026-11-28")  // the 27th has no edition, the 26th no digest
    #expect(await until { timeline.sections.count == 1 })
    #expect(timeline.sections.map(\.date) == ["2026-11-24"])
  }

  @Test func stopsAtTheFirstEdition() async {
    let source = FakeBriefSource()
    await source.serve(BriefDayFixture.day("2026-11-26"))
    let timeline = make(source, first: "2026-11-26")
    timeline.start(after: "2026-11-27")
    #expect(await until { timeline.sections.count == 1 })
    timeline.arrived(on: "2026-11-26")
    #expect(await until { timeline.tail == .start })
    #expect(await source.fetched == ["2026-11-26"], "nothing is asked for before the first edition")
  }

  @Test func aFailedReadOffersRetryAndKeepsWhatLoaded() async {
    let source = FakeBriefSource()
    await source.serve(BriefDayFixture.day("2026-11-27"))
    await source.serve(BriefDayFixture.day("2026-11-26"))
    await source.fail("2026-11-26")
    let timeline = make(source)
    timeline.start(after: "2026-11-28")
    #expect(await until { timeline.sections.count == 1 })
    timeline.arrived(on: "2026-11-27")
    #expect(await until { timeline.tail == .failed })
    #expect(timeline.sections.map(\.date) == ["2026-11-27"])

    await source.recover("2026-11-26")
    timeline.retry()
    #expect(await until { timeline.sections.count == 2 })
    #expect(timeline.tail == .loading)
  }

  @Test func aBlipIsRetriedOnceBeforeTheReaderSeesAnError() async {
    let source = FakeBriefSource()
    await source.serve(BriefDayFixture.day("2026-11-27"))
    await source.failOnce("2026-11-27")
    let timeline = make(source)
    timeline.start(after: "2026-11-28")
    #expect(await until { timeline.sections.count == 1 })
    #expect(timeline.tail == .loading, "the second read answered, so no error page")
    #expect(await source.fetched == ["2026-11-27", "2026-11-27"])
  }

  @Test func aDaySeenBeforeOpensWithNoNetwork() async {
    let source = FakeBriefSource()
    await source.save(BriefDayFixture.day("2026-11-27"))
    await source.fail("2026-11-27")
    let timeline = make(source)
    timeline.start(after: "2026-11-28")
    #expect(await until { timeline.sections.count == 1 })
    #expect(timeline.tail == .loading, "not failed: the saved day was enough, and the background read failing is not shown")
  }

  @Test func aDayLoadsItsStoriesAsSoonAsItIsAddedSoItsPreviewHasPictures() async throws {
    let source = FakeBriefSource()
    await source.serve(BriefDayFixture.day("2026-11-27"))
    let story = try BriefDayFixture.item(id: "00000001")
    await source.know("00000001", story)
    let timeline = make(source)
    timeline.start(after: "2026-11-28")
    // The reader has not arrived: the day page already previews the picture.
    #expect(await until { imageURL(timeline, page: 1) != nil })
    #expect(imageURL(timeline, page: 1)?.absoluteString == "https://example.com/a.jpg")
    guard case .day(let header) = timeline.sections[0].pages[0] else { Issue.record("no opening page"); return }
    #expect(header.top.first?.imageURL?.absoluteString == "https://example.com/a.jpg")
  }

  func imageURL(_ timeline: BriefTimeline, page: Int) -> URL? {
    guard let section = timeline.sections.first, case .story(let story) = section.pages[page] else { return nil }
    return story.imageURL
  }

  @Test func theSameDayAgainChangesNothingAndANewDayStartsOver() async {
    let source = FakeBriefSource()
    for date in ["2026-11-27", "2026-11-26"] { await source.serve(BriefDayFixture.day(date)) }
    let timeline = make(source)
    timeline.start(after: "2026-11-28")
    #expect(await until { timeline.sections.count == 1 })
    timeline.start(after: "2026-11-28")
    try? await Task.sleep(for: .milliseconds(50))
    #expect(await source.fetched == ["2026-11-27"])

    timeline.start(after: "2026-11-27")
    #expect(await until { timeline.sections.first?.date == "2026-11-26" })
    #expect(timeline.sections.map(\.date) == ["2026-11-26"])
  }
}
