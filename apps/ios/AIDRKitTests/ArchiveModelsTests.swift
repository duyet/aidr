import AIDRKit
import Foundation
import Testing

@testable import AIDR

/// The archive screens' models, which took the language once in `State(initialValue:)`
/// and so kept the old language after a switch in Settings.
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
    // 2026-11-20 is long settled by the clock, but the saved copy is from the day after it was
    // published, so the ranks still moved afterwards.
    let server = StubServer { _ in Reply(body: Data(ArchiveDayTests.vi.utf8)) }
    let cache = ContentCache(directory: dir)
    let early = Date(timeIntervalSince1970: TimeInterval(ArchiveCalendar.epochDay("2026-11-21")! * 86_400))
    try cache.write(Data(ArchiveDayTests.vi.utf8), meta: ContentMeta(fetchedAt: early), for: .day("2026-11-20", .vi))
    let model = ArchiveDayModel(date: "2026-11-20", lang: .vi, client: ArchiveClient(api: server.client(), cache: cache))
    await model.load(lang: .vi)
    #expect(dayRequests(server) == 1)
    let saved = try #require(cache.read(.day("2026-11-20", .vi)))
    #expect(ContentKey.day("2026-11-20", .vi).freshness(saved.meta, now: Date()) == .final, "refetched after it settled")

    // And a copy fetched after the settle point is not asked for again.
    await model.load(lang: .vi)
    #expect(dayRequests(server) == 1)
  }

  private func dayRequests(_ server: StubServer) -> Int {
    server.requests.filter { request in request.url?.path().hasSuffix(".md") == true }.count
  }
}
