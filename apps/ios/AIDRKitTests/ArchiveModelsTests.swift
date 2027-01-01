import AIDRKit
import Foundation
import os
import Testing

@testable import AIDR

@MainActor
struct ArchiveModelsTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "models-" + UUID().uuidString)

  private func client(_ server: StubServer) -> ArchiveClient {
    ArchiveClient(api: server.client(), cache: ContentCache(directory: dir))
  }

  @Test func monthHeadlinesFollowALanguageChangeWithoutRefetching() async throws {
    let body = Data(
      #"{"month":"2026-11","days":[{"date":"2026-11-27","count":3,"lead_id":"abc","title":"English headline","title_vi":"Tiêu đề tiếng Việt","image_url":"https://x.test/a.jpg","tags":["T"]},{"date":"2026-11-26","count":2,"lead_id":"def","title":"Only English","title_vi":null,"image_url":null,"tags":[]}]}"#.utf8)
    let server = StubServer { _ in Reply(body: body) }
    let model = ArchiveMonthModel(lang: .en, client: client(server))
    await model.load(lang: .en)
    #expect(model.summaries["2026-11-27"]?.leadTitle == "English headline")
    let requests = server.requests.count

    await model.load(lang: .vi)
    #expect(model.summaries["2026-11-27"]?.leadTitle == "Tiêu đề tiếng Việt")
    #expect(model.summaries["2026-11-26"]?.leadTitle == nil, "an untranslated headline is blank in VI, never English")
    #expect(model.summaries["2026-11-27"]?.tags == ["T"], "tags come with the month, no per-day story request")
    let storyRequests = server.requests.filter { request in request.url?.path().contains("story") == true }
    #expect(storyRequests.isEmpty)
    #expect(server.requests.count <= requests + 1)

    await model.load(lang: .en)
    #expect(model.summaries["2026-11-27"]?.leadTitle == "English headline")
  }

  @Test func theDayReloadsItsTwinWhenTheLanguageChanges() async throws {
    let server = StubServer { request in
      let lang = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "lang" }?.value
      return Reply(body: Data((lang == "vi" ? ArchiveDayTests.vi : ArchiveDayTests.en).utf8))
    }
    let model = ArchiveDayModel(date: "2026-11-20", lang: .en, client: client(server))
    await model.load(lang: .en)
    #expect(model.day == ArchiveDay.parse(markdown: ArchiveDayTests.en, date: "2026-11-20", lang: .en))

    await model.load(lang: .vi)
    #expect(model.lang == .vi)
    #expect(model.day == ArchiveDay.parse(markdown: ArchiveDayTests.vi, date: "2026-11-20", lang: .vi))
    #expect(model.day != ArchiveDay.parse(markdown: ArchiveDayTests.en, date: "2026-11-20", lang: .en))
  }

  @Test func aDayFetchedBeforeItSettledIsAskedForAgain() async throws {
    let server = StubServer { _ in Reply(body: Data(ArchiveDayTests.vi.utf8)) }
    let cache = ContentCache(directory: dir)
    let early = Date(timeIntervalSince1970: TimeInterval(ArchiveCalendar.epochDay("2026-11-21")! * 86_400))
    try cache.write(Data(ArchiveDayTests.vi.utf8), meta: ContentMeta(fetchedAt: early), for: .day("2026-11-20", .vi))
    let model = ArchiveDayModel(date: "2026-11-20", lang: .vi, client: ArchiveClient(api: server.client(), cache: cache))
    await model.load(lang: .vi)
    #expect(dayRequests(server) == 1)
    let saved = try #require(cache.read(.day("2026-11-20", .vi)))
    #expect(ContentKey.day("2026-11-20", .vi).freshness(saved.meta, now: Date()) == .final, "refetched after it settled")

    await model.load(lang: .vi)
    #expect(dayRequests(server) == 1)
  }

  private func slowMonthSetup() throws -> (model: ArchiveMonthModel, gate: DispatchSemaphore) {
    let current = ArchiveCalendar.month(of: ArchiveCalendar.today())
    let past = try #require(ArchiveCalendar.shiftMonth(current, -1))
    // Saved once the month had settled. A copy saved in the first days of the next month is fetched again,
    // and that request would wait on the gate.
    let lastDay = try #require(ArchiveCalendar.monthDates(past).last)
    let settled = try #require(ArchiveCalendar.settleInstant(day: lastDay))
    let cache = ContentCache(directory: dir)
    try cache.write(
      Data(#"{"month":"\#(past)","days":[]}"#.utf8), meta: ContentMeta(fetchedAt: settled), for: .month(past))
    let body = Data(#"{"month":"\#(current)","days":[]}"#.utf8)
    let gate = DispatchSemaphore(value: 0)
    let server = StubServer { _ in
      gate.wait()
      return Reply(body: body)
    }
    let model = ArchiveMonthModel(lang: .en, client: ArchiveClient(api: server.client(), cache: cache))
    return (model, gate)
  }

  private func waitUntilLoading(_ model: ArchiveMonthModel) async throws {
    for _ in 0..<200 {
      if model.isLoading { break }
      try await Task.sleep(for: .milliseconds(10))
    }
    #expect(model.isLoading, "the shown month is loading")
  }

  @Test func aSlowLoadDoesNotLeaveTheSpinnerOnAnotherMonth() async throws {
    let (model, gate) = try slowMonthSetup()
    let slow = Task { await model.load(lang: .en) }
    try await waitUntilLoading(model)

    model.step(-1)
    await model.load(lang: .en)
    #expect(!model.isLoading, "nothing is loading for the month on screen")

    gate.signal()
    await slow.value
    model.goToday()
    #expect(!model.isLoading, "the finished load cleared its own mark")
  }

  @Test func stepBackToAMonthStillLoadingShowsTheSpinner() async throws {
    let (model, gate) = try slowMonthSetup()
    let slow = Task { await model.load(lang: .en) }
    try await waitUntilLoading(model)

    model.step(-1)
    await model.load(lang: .en)
    model.goToday()
    #expect(model.isLoading, "the current month is still on its way")

    gate.signal()
    await slow.value
    #expect(!model.isLoading)
  }

  private func dayRequests(_ server: StubServer) -> Int {
    server.requests.filter { request in request.url?.path().hasSuffix(".md") == true }.count
  }

  @Test func theDayKeepsTheEditionItAlreadyReadWhenTheServerSaysNotFound() async throws {
    let cache = ContentCache(directory: dir)
    let early = Date(timeIntervalSince1970: TimeInterval(ArchiveCalendar.epochDay("2026-11-21")! * 86_400))
    try cache.write(Data(ArchiveDayTests.en.utf8), meta: ContentMeta(fetchedAt: early), for: .day("2026-11-20", .en))
    let server = StubServer { _ in Reply(status: 404, body: Data(#"{"error":"not_found"}"#.utf8)) }
    let model = ArchiveDayModel(date: "2026-11-20", lang: .en, client: ArchiveClient(api: server.client(), cache: cache))
    await model.load(lang: .en)
    #expect(dayRequests(server) == 1, "it did ask again")
    #expect(model.phase == .loaded)
    #expect(model.day == ArchiveDay.parse(markdown: ArchiveDayTests.en, date: "2026-11-20", lang: .en))
  }

  @Test func aDayNobodyHasReadIsEmptyWhenTheServerSaysNotFound() async throws {
    let server = StubServer { _ in Reply(status: 404, body: Data(#"{"error":"not_found"}"#.utf8)) }
    let model = ArchiveDayModel(date: "2026-11-20", lang: .en, client: client(server))
    await model.load(lang: .en)
    #expect(model.phase == .empty)
    #expect(model.day == nil)
  }

  // MARK: The week boundary, 2026-12-13T17:07Z = Monday 00:07 in Vietnam

  private nonisolated static let boundary = Date(
    timeIntervalSince1970: TimeInterval(ArchiveCalendar.epochDay("2026-12-13")! * 86_400 + 17 * 3600 + 7 * 60))

  private nonisolated static func weekJSON(_ week: String) -> Data {
    let body = ArchiveWeekTests.json
      .replacingOccurrences(of: "2026-W46", with: week)
      .replacingOccurrences(of: "2026-11-09", with: "2026-12-07")
      .replacingOccurrences(of: "2026-11-15", with: "2026-12-13")
    return Data(body.utf8)
  }

  @Test func atTheWeekBoundaryEditionsAreStillVietnamDays() {
    let today = ArchiveCalendar.today(Self.boundary)
    #expect(today == "2026-12-14", "17:07Z is already Monday in Ho Chi Minh, whatever the device zone")
    #expect(ArchiveCalendar.weeks(today: today).prefix(2) == ["2026-W51", "2026-W50"])
    #expect(ArchiveCalendar.lastClosedWeek(today: today) == "2026-W50")
    let days = ArchiveCalendar.weekDates("2026-W50")
    #expect(days?.first == "2026-12-07")
    #expect(days?.last == "2026-12-13")
  }

  @Test func theWeekScreenShowsTheWeekTheServerHasForIt() async throws {
    let server = StubServer { _ in Reply(body: Self.weekJSON("2026-W50")) }
    let model = ArchiveWeekModel(week: "2026-W50", client: client(server), now: { Self.boundary })
    await model.load()
    #expect(model.phase == .loaded)
    #expect(model.edition?.startDate == "2026-12-07")
    #expect(model.edition?.endDate == "2026-12-13")
    #expect(model.edition?.stories(in: .en).map(\.itemId) == ["a1", "b2"])
    #expect(model.issue == 11)
  }

  @Test func theWeekScreenKeepsTheEditionItAlreadyReadWhenTheServerSaysNotFound() async throws {
    // The calendar read W50 at 17:05Z. At 17:07Z the server had no row and no longer counted W50 as open, so it
    // answered 404 until the snapshot landed at 17:15Z. The screen used to throw the cached edition away.
    let cache = ContentCache(directory: dir)
    let read = Self.boundary.addingTimeInterval(-120)
    try cache.write(Self.weekJSON("2026-W50"), meta: ContentMeta(fetchedAt: read, provisional: true), for: .week("2026-W50"))
    let server = StubServer { _ in Reply(status: 404, body: Data(#"{"error":"week_not_found"}"#.utf8)) }
    let model = ArchiveWeekModel(
      week: "2026-W50", client: ArchiveClient(api: server.client(), cache: cache), now: { Self.boundary })
    await model.load()
    #expect(server.requests.contains { $0.url?.path().hasSuffix("api/week/2026-W50") == true }, "it did ask again")
    #expect(model.phase == .loaded)
    #expect(model.edition?.stories(in: .en).count == 2)
  }

  @Test func aWeekNobodyHasReadIsMissingWhenTheServerSaysNotFound() async throws {
    let server = StubServer { _ in Reply(status: 404, body: Data(#"{"error":"week_not_found"}"#.utf8)) }
    let model = ArchiveWeekModel(week: "2026-W51", client: client(server), now: { Self.boundary })
    await model.load()
    #expect(model.phase == .missing)
    #expect(model.edition == nil)
  }

  @Test func theWeeksListOpensOnTheNewestWeekThatExists() async throws {
    let open = OSAllocatedUnfairLock(initialState: false)
    let server = StubServer { request in
      let path = request.url?.path() ?? ""
      if path.hasSuffix("2026-W51") && !open.withLock({ $0 }) {
        return Reply(status: 404, body: Data(#"{"error":"week_not_found"}"#.utf8))
      }
      return Reply(body: Self.weekJSON(String(path.suffix(8))))
    }
    let model = ArchiveWeeksModel(client: client(server), now: { Self.boundary })
    #expect(model.weeks.first == "2026-W51", "before it asks, the open week leads")
    await model.refresh()
    #expect(model.weeks.first == "2026-W50", "an empty W51 is not the way in")
    #expect(model.editions["2026-W50"]?.stories(in: .en).count == 2)
    #expect(model.weeks.count == ArchiveCalendar.weeks(today: "2026-12-14").count - 1)

    open.withLock { $0 = true }
    await model.refresh()
    #expect(model.weeks.first == "2026-W51", "the open week is back as soon as it exists")
  }
}
