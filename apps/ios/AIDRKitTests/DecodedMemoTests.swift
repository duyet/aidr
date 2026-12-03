import Foundation
import Testing

@testable import AIDRKit

/// A body is decoded once per process: a second read, a 304 and the launch's
/// several readers all reuse it, and only a write through ContentCache makes
/// the next read go to disk.
struct DecodedMemoTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "memo-" + UUID().uuidString)

  static func story(_ title: String, id: String = "aaaaaaaa") -> Data {
    Data(#"{"id":"\#(id)","title":"\#(title)"}"#.utf8)
  }

  private func file(_ cache: ContentCache, _ key: ContentKey) throws -> URL {
    try #require(cache.fileURL(key))
  }

  @Test func aSecondReadComesFromMemory() throws {
    let cache = ContentCache(directory: dir)
    let content = ContentClient(cache: cache)
    try cache.write(Self.story("First"), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    #expect(content.cachedStory("aaaaaaaa")?.value.title == "First")
    try Data("not json".utf8).write(to: try file(cache, .story("aaaaaaaa")))
    #expect(content.cachedStory("aaaaaaaa")?.value.title == "First", "the second read did not touch the disk")
    #expect(DecodedMemo.shared.decodes(try file(cache, .story("aaaaaaaa"))) == 1)
  }

  @Test func aWriteThroughTheCacheIsReadAgain() throws {
    let cache = ContentCache(directory: dir)
    let content = ContentClient(cache: cache)
    try cache.write(Self.story("First"), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    #expect(content.cachedStory("aaaaaaaa")?.value.title == "First")
    try cache.write(Self.story("Second"), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    #expect(content.cachedStory("aaaaaaaa")?.value.title == "Second")
  }

  @Test func removeAndClearForgetTheBody() throws {
    let cache = ContentCache(directory: dir)
    let content = ContentClient(cache: cache)
    try cache.write(Self.story("First"), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    #expect(content.cachedStory("aaaaaaaa") != nil)
    cache.remove(.story("aaaaaaaa"))
    #expect(content.cachedStory("aaaaaaaa") == nil)

    try cache.write(Self.story("Again"), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    #expect(content.cachedStory("aaaaaaaa") != nil)
    cache.clear()
    #expect(content.cachedStory("aaaaaaaa") == nil)
  }

  @Test func aReaderThatLostARaceWithAWriteKeepsNothing() throws {
    let cache = ContentCache(directory: dir)
    let memo = DecodedMemo()
    let target = try file(cache, .story("aaaaaaaa"))
    let token = memo.token(target)
    memo.forget(target)  // what ContentCache.write does
    memo.store(Loaded(value: "old", meta: ContentMeta(fetchedAt: Date())), target, token: token)
    #expect(memo.loaded(target, as: String.self) == nil)
  }

  @Test func theLeastRecentlyUsedBodyGoesPastTheCapacity() {
    let memo = DecodedMemo()
    let urls = (0...DecodedMemo.capacity).map { dir.appending(path: "story/s\($0)") }
    for url in urls.dropLast() { memo.store(Loaded(value: url.lastPathComponent, meta: ContentMeta(fetchedAt: Date())), url, token: memo.token(url)) }
    #expect(memo.loaded(urls[0], as: String.self)?.value == "s0", "read again: now the most recent")
    let last = urls[DecodedMemo.capacity]
    memo.store(Loaded(value: "last", meta: ContentMeta(fetchedAt: Date())), last, token: memo.token(last))
    #expect(memo.loaded(urls[0], as: String.self) != nil)
    #expect(memo.loaded(urls[1], as: String.self) == nil, "the least recently used body went")
  }

  @Test func a304ReusesTheDecodedFeedAndRewritesNothing() async throws {
    let body = try Fixtures.data("feed")
    let server = StubServer { request in
      if request.value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"" { return Reply(status: 304) }
      return Reply(headers: ["ETag": "W/\"v1\""], body: body)
    }
    let cache = ContentCache(directory: dir)
    let content = ContentClient(api: server.client(), cache: cache)
    let first = try await content.feed(force: true)
    let feedFile = try file(cache, .feed)
    let written = try FileManager.default.attributesOfItem(atPath: feedFile.path(percentEncoded: false))[.modificationDate] as? Date
    try await Task.sleep(for: .milliseconds(50))

    let second = try await content.feed(force: true)
    #expect(server.requests.count == 2)
    #expect(DecodedMemo.shared.decodes(feedFile) == 1, "a 304 is the bytes already decoded")
    #expect(second.value == first.value)
    #expect(second.meta.fetchedAt == first.meta.fetchedAt)
    #expect(second.meta.validatedAt > first.meta.validatedAt, "Today's 'saved at' moves on a 304")
    let after = try FileManager.default.attributesOfItem(atPath: feedFile.path(percentEncoded: false))[.modificationDate] as? Date
    #expect(after == written, "the body is not rewritten to move one date")
    #expect(cache.read(.feed)?.meta.validatedAt == second.meta.validatedAt, "the check time survives a relaunch")
  }

  /// Launch: the app's warm-up, the Feed tab, Today and the refresh job all
  /// want the saved feed at once.
  @Test func launchReadersShareOneDecode() async throws {
    let cache = ContentCache(directory: dir)
    try cache.write(try Fixtures.data("feed"), meta: ContentMeta(fetchedAt: Date()), for: .feed)
    let server = StubServer { _ in Reply(status: 500) }
    let content = ContentClient(api: server.client(), cache: cache)
    async let warm = content.savedFeed()
    async let brief = content.savedFeed()
    async let today = content.feed()
    async let job = content.feed()
    let (a, b, c, d) = try await (warm, brief, today, job)
    #expect(a != nil && b != nil && c.value == d.value)
    let feedFile = try file(cache, .feed)
    #expect(DecodedMemo.shared.decodes(feedFile) == 1)
    #expect(server.requests.isEmpty, "a copy checked a moment ago is used as is")

    _ = try await content.feed()  // back to the app a minute later
    #expect(DecodedMemo.shared.decodes(feedFile) == 1)
  }

  @Test func aSavedStoryIsKnownWithoutReadingIt() throws {
    let cache = ContentCache(directory: dir)
    #expect(!cache.contains(.story("aaaaaaaa")))
    try cache.write(Self.story("First"), meta: ContentMeta(fetchedAt: Date()), for: .story("aaaaaaaa"))
    #expect(cache.contains(.story("aaaaaaaa")))
    #expect(cache.contains(.story("aaaaaaaa-and-the-rest-of-the-id")), "keyed by the first 8 characters")
  }
}
