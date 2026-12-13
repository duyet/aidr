import Foundation
import Testing

@testable import AIDR
@testable import AIDRKit

@MainActor
struct ModelTimelineTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "timeline-" + UUID().uuidString)

  private func origin() -> StubServer {
    StubServer { request in
      let query = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems ?? []
      let before = query.first { $0.name == "before" }?.value
      let filter = query.first { $0.name == "filter" }?.value ?? "all"
      let body: String
      switch (before, filter) {
      case (nil, "flagship"):
        body = ModelReleasesTests.paged([ModelReleasesTests.release("f", date: "2026-12-10")], next: nil, filter: "flagship")
      case (nil, _):
        body = ModelReleasesTests.paged(
          [ModelReleasesTests.release("a", date: "2026-12-11"), ModelReleasesTests.release("b", date: "2026-12-09")], next: "2026-12-09")
      case (let cursor?, _) where cursor == "2026-12-09":
        body = ModelReleasesTests.paged([ModelReleasesTests.release("c", date: "2026-11-30")], next: nil)
      default:
        return Reply(status: 500)
      }
      return Reply(body: Data(body.utf8))
    }
  }

  private func makeTimeline(_ server: StubServer, filter: String? = nil) -> ModelTimeline {
    let defaults = UserDefaults(suiteName: "timeline-" + UUID().uuidString)!
    if let filter { defaults.set(filter, forKey: SettingsKey.modelsFilter) }
    return ModelTimeline(
      lang: .en, content: ContentClient(api: server.client(), cache: ContentCache(directory: dir)), defaults: defaults)
  }

  @Test func showMoreAppendsTheOlderPageAndTheCursorEnds() async throws {
    let server = origin()
    let timeline = makeTimeline(server)
    await timeline.load()
    #expect(timeline.page?.releases.map(\.id) == ["a", "b"])
    #expect(timeline.page?.nextBefore == "2026-12-09")
    await timeline.loadMore()
    #expect(timeline.page?.releases.map(\.id) == ["a", "b", "c"])
    #expect(timeline.page?.nextBefore == nil, "the button is gone")
    #expect(!timeline.isLoadingMore && !timeline.moreFailed)
    let asked = server.requests.compactMap { $0.url?.query() }
    #expect(asked == ["lang=en&limit=50&filter=all", "lang=en&limit=50&filter=all&before=2026-12-09"])
  }

  @Test func aFailedPageLeavesTheButtonUsable() async throws {
    let server = StubServer { request in
      request.url?.query()?.contains("before") == true
        ? Reply(status: 500)
        : Reply(body: Data(ModelReleasesTests.paged([ModelReleasesTests.release("a", date: "2026-12-11")], next: "2026-12-11").utf8))
    }
    let timeline = makeTimeline(server)
    await timeline.load()
    await timeline.loadMore()
    #expect(timeline.moreFailed && !timeline.isLoadingMore)
    #expect(timeline.page?.nextBefore == "2026-12-11" && timeline.page?.releases.count == 1)
  }

  @Test func changingTheFilterStartsOverOnItsOwnFirstPage() async throws {
    let server = origin()
    let timeline = makeTimeline(server, filter: "all")
    await timeline.load()
    await timeline.loadMore()
    timeline.select(.flagship)
    #expect(timeline.page == nil, "no older pages of the old filter carry over")
    await timeline.load()
    #expect(timeline.page?.releases.count == 1 && timeline.page?.nextBefore == nil)
    #expect(server.requests.last?.url?.query() == "lang=en&limit=50&filter=flagship")
  }

  @Test func theChosenFilterIsRememberedOnTheDevice() {
    #expect(makeTimeline(origin(), filter: "upstream").filter == .upstream)
    #expect(makeTimeline(origin(), filter: "nonsense").filter == .all)
    #expect(makeTimeline(origin()).filter == .all)
  }
}
