import AIDRKit
import Foundation
import Testing

@MainActor
struct RefreshJobTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "refresh-" + UUID().uuidString)

  @Test func theFeedIsAskedOnceInTwoMinutesAndRevalidatedAfterwards() async throws {
    let body = try Fixtures.data("feed")
    let server = StubServer { request in
      if request.value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"" { return Reply(status: 304) }
      return Reply(headers: ["ETag": "W/\"v1\""], body: body)
    }
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    let notifier = NotifyScheduler(center: FakeCenter(), defaults: UserDefaults(suiteName: UUID().uuidString)!)
    let feedRequests = { server.requests.filter { $0.url?.path() == "/api/feed" } }

    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    #expect(feedRequests().count == 1)
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    #expect(feedRequests().count == 1, "a launch refresh and a tab refresh seconds apart share one request")
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session, force: true))
    #expect(feedRequests().count == 2)
    #expect(feedRequests()[1].value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"")
    #expect(SnapshotStore(directory: dir).load() == (try Fixtures.feed()), "the screens read what the job stored")
  }

  @Test func aFailedFetchKeepsTheSavedEdition() async throws {
    let body = try Fixtures.data("feed")
    let up = Flag(true)
    let server = StubServer { _ in up.value ? Reply(body: body) : Reply(status: 503) }
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    let notifier = NotifyScheduler(center: FakeCenter(), defaults: UserDefaults(suiteName: UUID().uuidString)!)
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    up.value = false
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session, force: true) == false)
    #expect(SnapshotStore(directory: dir).load() != nil)
  }
}

/// A flag a test flips while the stub server is answering.
final class Flag: @unchecked Sendable {
  private let lock = NSLock()
  private var stored: Bool
  init(_ value: Bool) { stored = value }
  var value: Bool {
    get { lock.withLock { stored } }
    set { lock.withLock { stored = newValue } }
  }
}
