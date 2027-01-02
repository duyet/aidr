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
    #expect(content.cachedFeed()?.value == (try Fixtures.feed()), "the screens read what the job stored")
  }

  @Test func aRefreshSavesTheDigestStoriesForOffline() async throws {
    let feedBody = try Fixtures.data("feed")
    let storyBody = try Fixtures.data("story")
    let server = StubServer { request in
      Reply(body: request.url?.path().hasPrefix("/api/story/") == true ? storyBody : feedBody)
    }
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    let notifier = NotifyScheduler(center: FakeCenter(), defaults: UserDefaults(suiteName: UUID().uuidString)!)
    let storyRequests = { server.requests.filter { $0.url?.path().hasPrefix("/api/story/") == true } }

    let ids = RefreshJob.digestStoryIDs(try Fixtures.feed(), lang: .en)
    #expect(!ids.isEmpty, "the fixture's digest names stories")
    #expect(content.cachedStory(ids[0]) == nil)
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    for id in ids { #expect(content.cachedStory(id) != nil, "story \(id) opens offline") }
    #expect(storyRequests().count == ids.count)

    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    #expect(storyRequests().count == ids.count, "fresh copies are not asked for again")
  }

  @Test func storiesAlreadySavedAreNotAskedForAgainWhateverTheirAge() async throws {
    let feedBody = try Fixtures.data("feed")
    let storyBody = try Fixtures.data("story")
    let server = StubServer { request in
      Reply(body: request.url?.path().hasPrefix("/api/story/") == true ? storyBody : feedBody)
    }
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    let notifier = NotifyScheduler(center: FakeCenter(), defaults: UserDefaults(suiteName: UUID().uuidString)!)
    let storyRequests = { server.requests.filter { $0.url?.path().hasPrefix("/api/story/") == true } }
    let ids = RefreshJob.digestStoryIDs(try Fixtures.feed(), lang: .en)
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    #expect(storyRequests().count == ids.count)

    let old = ContentMeta(fetchedAt: Date().addingTimeInterval(-11 * 60))
    for id in ids {
      let entry = try #require(content.cache.read(.story(id)))
      try content.cache.write(entry.data, meta: old, for: .story(id))
    }
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session, force: true))
    #expect(storyRequests().count == ids.count, "no story is asked for again")

    content.cache.remove(.story(ids[0]))
    #expect(await RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session))
    #expect(storyRequests().count == ids.count + 1, "the one story the phone lacks is fetched")
  }

  @Test func lowPowerModeSkipsThePictures() async throws {
    let feedBody = try Fixtures.data("feed")
    let storyBody = try Fixtures.data("story")
    let server = StubServer { request in
      Reply(body: request.url?.path().hasPrefix("/api/story/") == true ? storyBody : feedBody)
    }
    let notifier = NotifyScheduler(center: FakeCenter(), defaults: UserDefaults(suiteName: UUID().uuidString)!)
    let thumbRequests = { server.requests.filter { $0.url?.path().hasPrefix("/api/thumb/") == true } }

    let saving = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    #expect(await RefreshJob.run(content: saving, notifier: notifier, lang: .en, session: server.session, lowPower: true))
    #expect(thumbRequests().isEmpty, "Low Power Mode keeps the text and leaves the pictures")

    let normal = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    #expect(await RefreshJob.run(content: normal, notifier: notifier, lang: .en, session: server.session, force: true, lowPower: false))
    #expect(!thumbRequests().isEmpty)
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
    #expect(content.cachedFeed() != nil)
  }

  @Test func launchRefreshAndTheScreensShareOneFeedRequest() async throws {
    let body = try Fixtures.data("feed")
    let server = StubServer { request in
      Thread.sleep(forTimeInterval: 0.3)
      if request.value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"" { return Reply(status: 304) }
      return Reply(headers: ["ETag": "W/\"v1\""], body: body)
    }
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir))
    let notifier = NotifyScheduler(center: FakeCenter(), defaults: UserDefaults(suiteName: UUID().uuidString)!)
    let feedRequests = { server.requests.filter { $0.url?.path() == "/api/feed" } }

    async let job = RefreshJob.run(content: content, notifier: notifier, lang: .en, session: server.session)
    async let today = content.feed()
    let (ran, loaded) = try await (job, today)
    #expect(ran)
    #expect(loaded.value == (try Fixtures.feed()))
    _ = try await content.feed()  // Brief, a moment later
    #expect(feedRequests().count == 1)

    let pulled = try await content.feed(force: true)
    #expect(feedRequests().count == 2)
    #expect(feedRequests()[1].value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"")
    #expect(pulled.meta.validatedAt > loaded.meta.validatedAt, "Settings shows when the feed was last checked")
  }

  // MARK: How often the app coming forward refreshes

  @Test func onlyARefreshThatWorkedHoldsTheNextOneBack() async {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    var clock = Date(timeIntervalSince1970: 1_800_000_000)
    let throttle = RefreshThrottle(defaults: defaults, now: { clock })
    #expect(throttle.isDue)

    #expect(await throttle.run { false } == false)
    #expect(throttle.isDue, "offline at launch: the next time the app opens asks again at once")
    #expect(defaults.object(forKey: SettingsKey.lastRefresh) == nil)

    #expect(await throttle.run { true })
    clock += 60
    #expect(!throttle.isDue)
    #expect(!RefreshThrottle(defaults: defaults, now: { clock }).isDue, "a relaunch remembers it")
    clock += 61
    #expect(throttle.isDue)
  }

  @Test func aRefreshStillRunningCountsForTwoMinutes() async {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    var clock = Date(timeIntervalSince1970: 1_800_000_000)
    let throttle = RefreshThrottle(defaults: defaults, now: { clock })
    let gate = Gate()
    let launch = Task {
      await throttle.run {
        await gate.wait()
        return false
      }
    }
    while await gate.arrived == 0 { await Task.yield() }
    #expect(!throttle.isDue, "launch asks twice and gets one refresh")
    #expect(defaults.object(forKey: SettingsKey.lastRefresh) == nil, "nothing is saved before it works")
    clock += 60 * 60
    #expect(throttle.isDue, "iOS froze the app with a refresh running; an hour later it does not block a new one")
    await gate.open()
    _ = await launch.value
  }
}

final class Flag: @unchecked Sendable {
  private let lock = NSLock()
  private var stored: Bool
  init(_ value: Bool) { stored = value }
  var value: Bool {
    get { lock.withLock { stored } }
    set { lock.withLock { stored = newValue } }
  }
}
