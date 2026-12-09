import Foundation
import Testing

@testable import AIDR
@testable import AIDRKit

/// SwiftUI builds a screen's store again whenever the view is re-created (a
/// scene-phase change rebuilds RootView and the Feed tab). Those stores must
/// paint from memory: no disk read and no decode on the main actor.
@MainActor
struct FeedStoreTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "stores-" + UUID().uuidString)

  @Test func storesBuiltAgainPaintFromMemoryWithoutADecode() async throws {
    let cache = ContentCache(directory: dir)
    try cache.write(try Fixtures.data("feed"), meta: ContentMeta(fetchedAt: Date()), for: .feed)
    let server = StubServer { _ in Reply(status: 500) }
    let content = ContentClient(api: server.client(), cache: cache)
    let feedFile = try #require(cache.fileURL(.feed))

    let first = TodayStore(content: content)
    #expect(first.feed == nil, "nothing is decoded yet, and the store reads no disk itself")
    #expect(DecodedMemo.shared.decodes(feedFile) == 0)
    await first.refreshIfStale()
    let feed = try #require(first.feed, "the saved feed paints before any network")
    #expect(DecodedMemo.shared.decodes(feedFile) == 1)

    let today = TodayStore(content: content)
    let brief = BriefStore(
      lang: .en, content: content, readDaysStore: BriefReadDaysStore(defaults: UserDefaults(suiteName: UUID().uuidString)!),
      environment: [:])
    let storyID = try #require(feed.days.first?.items.first?.id)
    let story = StoryStore(id: storyID, content: content)
    #expect(today.feed == feed)
    #expect(brief.feed == feed)
    #expect(story.item?.id == storyID, "a story page paints the feed's copy in its first frame")
    await today.refreshIfStale()
    #expect(DecodedMemo.shared.decodes(feedFile) == 1)
    #expect(server.requests.isEmpty)
  }

  @Test func todaySearchBuildsItsIndexOnTheFirstSearch() async throws {
    let cache = ContentCache(directory: dir)
    try cache.write(try Fixtures.data("feed"), meta: ContentMeta(fetchedAt: Date()), for: .feed)
    let store = TodayStore(content: ContentClient(api: StubServer { _ in Reply(status: 500) }.client(), cache: cache))
    await store.refreshIfStale()
    let item = try #require(store.feed?.days.first?.items.first)
    let word = try #require(item.title.split(separator: " ").first.map(String.init))
    #expect(store.search(word, lang: .en).contains { $0.id == item.id })
  }
}
