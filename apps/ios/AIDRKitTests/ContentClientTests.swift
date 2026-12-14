import Foundation
import Testing
import os

@testable import AIDRKit

struct ContentClientTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "client-" + UUID().uuidString)

  private func origin(slow: TimeInterval = 0) throws -> StubServer {
    let body = try Fixtures.data("feed")
    return StubServer { request in
      if slow > 0 { Thread.sleep(forTimeInterval: slow) }
      if request.value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"" {
        return Reply(status: 304, headers: ["ETag": "W/\"v1\""])
      }
      return Reply(headers: ["ETag": "W/\"v1\""], body: body)
    }
  }

  private func client(_ server: StubServer) -> ContentClient {
    ContentClient(api: server.client(), cache: ContentCache(directory: dir))
  }

  @Test func theFeedIsStoredWithItsEtag() async throws {
    let server = try origin()
    let content = client(server)
    let fetched = try #require(try await content.fetch(.feed))
    #expect(fetched.changed)
    #expect(fetched.meta.etag == "W/\"v1\"")
    #expect(content.cached(.feed)?.data == fetched.data)
    let query = URLComponents(url: server.requests[0].url!, resolvingAgainstBaseURL: false)!.queryItems ?? []
    #expect(query.contains(URLQueryItem(name: "lang", value: "en")), "the form the origin caches")
  }

  @Test func anUnchangedFeedCostsA304AndKeepsTheBytes() async throws {
    let server = try origin()
    let content = client(server)
    let first = try #require(try await content.fetch(.feed))
    let second = try #require(try await content.fetch(.feed))
    #expect(server.requests.count == 2)
    #expect(server.requests[1].value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"")
    #expect(!second.changed)
    #expect(second.data == first.data)
    #expect(second.meta.fetchedAt == first.meta.fetchedAt, "the bytes are still the first download")
    #expect(second.meta.validatedAt >= first.meta.validatedAt)
    #expect(content.cached(.feed)?.data == first.data)
  }

  @Test func a200ForTheFeedDecodesOnceAndTheEtagComesFromTheMetaLine() async throws {
    let server = try origin()
    let content = client(server)
    _ = try await content.feed()
    let url = try #require(content.cache.fileURL(.feed))
    #expect(DecodedMemo.shared.decodes(url) == 1, "the check that the body decodes is the decode")
    #expect(content.cache.readMeta(.feed)?.etag == "W/\"v1\"")
    _ = try await content.feed(force: true)
    #expect(server.requests[1].value(forHTTPHeaderField: "If-None-Match") == "W/\"v1\"")
    #expect(DecodedMemo.shared.decodes(url) == 1, "a 304 reuses the decoded feed")
  }

  @Test func aBodyThatDoesNotDecodeNeverReplacesAGoodCopy() async throws {
    let good = try Fixtures.data("feed")
    let bad = OSAllocatedUnfairLock(initialState: false)
    let server = StubServer { _ in bad.withLock { $0 } ? Reply(body: Data("<html>oops</html>".utf8)) : Reply(body: good) }
    let content = client(server)
    _ = try await content.fetch(.feed)
    bad.withLock { $0 = true }
    await #expect(throws: (any Error).self) { try await content.fetch(.feed) }
    #expect(content.cached(.feed)?.data == good)
  }

  private func feedBody(_ edit: (inout [String: Any]) -> Void) throws -> Data {
    var json = try #require(try JSONSerialization.jsonObject(with: Fixtures.data("feed")) as? [String: Any])
    edit(&json)
    return try JSONSerialization.data(withJSONObject: json)
  }

  private func replacingGoodFeed(with bad: Data) async throws {
    let good = try Fixtures.data("feed")
    let flipped = OSAllocatedUnfairLock(initialState: false)
    let server = StubServer { _ in
      flipped.withLock { $0 } ? Reply(headers: ["ETag": "W/\"v2\""], body: bad) : Reply(headers: ["ETag": "W/\"v1\""], body: good)
    }
    let content = client(server)
    let first = try #require(try await content.fetch(.feed))
    flipped.withLock { $0 = true }
    await #expect(throws: (any Error).self) { try await content.fetch(.feed) }
    #expect(content.cached(.feed)?.data == good)
    #expect(content.cached(.feed)?.meta.etag == "W/\"v1\"")
    #expect(content.cached(.feed)?.meta.fetchedAt == first.meta.fetchedAt)
  }

  @Test func aFeedWhoseEveryStoryFailsToDecodeNeverReplacesAGoodCopy() async throws {
    let bad = try feedBody { json in
      var days = json["days"] as? [[String: Any]] ?? []
      for index in days.indices {
        let items = days[index]["items"] as? [[String: Any]] ?? []
        days[index]["items"] = items.map { item -> [String: Any] in
          var copy = item
          copy["id"] = 7
          return copy
        }
      }
      json["days"] = days
    }
    try await replacingGoodFeed(with: bad)
  }

  @Test func aFeedWithNoDaysNeverReplacesAGoodCopy() async throws {
    try await replacingGoodFeed(with: try feedBody { $0["days"] = [] as [Any] })
  }

  @Test func anEmptyFeedIsKeptWhenNothingIsSaved() async throws {
    let body = try feedBody { $0["days"] = [] as [Any] }
    let content = client(StubServer { _ in Reply(body: body) })
    _ = try await content.fetch(.feed)
    #expect(content.cached(.feed)?.data == body, "with nothing saved there is nothing to protect")
  }

  @Test func aBadTldrOrCountStillStoresTheFeed() async throws {
    let body = try feedBody { json in
      json["tldr"] = ["date": 5, "bullets_en": [String: Any]()] as [String: Any]
      json["totalStories"] = "152"
      json["updatedAt"] = "soon"
    }
    let content = client(StubServer { _ in Reply(body: body) })
    _ = try await content.fetch(.feed)
    let feed = try #require(content.cachedFeed())
    #expect(feed.value.days.count == 4)
    #expect(feed.value.totalStories == nil)
  }

  @Test func aMissingDayOrWeekIsNilNotAnError() async throws {
    let server = StubServer { _ in Reply(status: 404) }
    let content = client(server)
    #expect(try await content.fetch(.day("2026-11-20", .vi)) == nil)
    #expect(try await content.fetch(.week("2026-W47")) == nil)
    await #expect(throws: APIError.http(status: 404)) { try await content.fetch(.feed) }
  }

  @Test func aServerErrorThrowsAndKeepsTheCache() async throws {
    let body = try Fixtures.data("feed")
    let failing = OSAllocatedUnfairLock(initialState: false)
    let server = StubServer { _ in failing.withLock { $0 } ? Reply(status: 503) : Reply(body: body) }
    let content = client(server)
    _ = try await content.fetch(.feed)
    failing.withLock { $0 = true }
    await #expect(throws: APIError.http(status: 503)) { try await content.fetch(.feed) }
    #expect(content.cached(.feed)?.data == body)
  }

  @Test func aTransientServerErrorIsRetriedAndTheContentLoads() async throws {
    let body = try Fixtures.data("feed")
    let calls = OSAllocatedUnfairLock(initialState: 0)
    let server = StubServer { _ in
      calls.withLock { $0 += 1; return $0 } == 1 ? Reply(status: 503) : Reply(body: body)
    }
    let fetched = try #require(try await client(server).fetch(.feed))
    #expect(fetched.data == body)
    #expect(server.requests.count == 2)
  }

  @Test func aMissingDayIsAnAnswerAndIsNotRetried() async throws {
    let server = StubServer { _ in Reply(status: 404) }
    #expect(try await client(server).fetch(.day("2026-11-20", .en)) == nil)
    #expect(server.requests.count == 1)
  }

  @Test func concurrentCallersShareOneRequest() async throws {
    let server = try origin(slow: 0.4)
    let content = client(server)
    async let a = content.fetch(.feed)
    async let b = content.fetch(.feed)
    _ = try await (a, b)
    #expect(server.requests.count == 1)
  }

  @Test func loadSkipsTheNetworkWhileTheCopyIsFresh() async throws {
    let server = try origin()
    let content = client(server)
    _ = try await content.load(.feed)
    _ = try await content.load(.feed)
    #expect(server.requests.count == 1, "the second read is inside the two-minute window")
    let later = Date().addingTimeInterval(180)
    let again = try #require(try await content.load(.feed, now: later))
    #expect(server.requests.count == 2)
    #expect(!again.changed)
  }

  @Test func anOverriddenOriginIsAskedEveryTimeForTheFeed() async throws {
    let server = try origin()
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: dir), alwaysRevalidate: true)
    _ = try await content.load(.feed)
    _ = try await content.load(.feed)
    #expect(server.requests.count == 2, "the offline UI tests rely on this: a fresh copy would hide the offline note")
  }

  @Test func aProvisionalWeekIsRememberedAsProvisional() async throws {
    let body = Data(#"{"week":"2026-W48","start_date":"2026-11-23","end_date":"2026-11-29","provisional":true,"stories":[]}"#.utf8)
    let server = StubServer { _ in Reply(body: body) }
    let content = client(server)
    let fetched = try #require(try await content.fetch(.week("2026-W48")))
    #expect(fetched.meta.provisional)
  }

  private func storyOrigin() throws -> (server: StubServer, id: String) {
    let body = try Fixtures.data("story")
    let id = try APIClient.decode(Item.self, from: body).id
    let server = StubServer { request in
      if request.value(forHTTPHeaderField: "If-None-Match") == "W/\"s1\"" {
        return Reply(status: 304, headers: ["ETag": "W/\"s1\""])
      }
      return Reply(headers: ["ETag": "W/\"s1\""], body: body)
    }
    return (server, id)
  }

  @Test func aStoryIsAskedForByItsFullId() async throws {
    let (server, id) = try storyOrigin()
    #expect(id.count > 8)
    _ = try await client(server).fetch(.story(id))
    #expect(server.requests[0].url?.path == "/api/story/\(id)")

    let (short, _) = try storyOrigin()
    _ = try await client(short).fetch(.story(String(id.prefix(8))))
    #expect(short.requests[0].url?.path == "/api/story/\(id.prefix(8))", "an 8-character id stays 8 characters")
  }

  @Test func theFullIdAndThePrefixShareOneCacheEntry() async throws {
    let (server, id) = try storyOrigin()
    let content = client(server)
    let fetched = try #require(try await content.fetch(.story(id)))
    #expect(content.cached(.story(String(id.prefix(8))))?.data == fetched.data)
  }

  @Test func aStoryRevalidatesWithItsEtagAndCostsA304() async throws {
    let (server, id) = try storyOrigin()
    let content = client(server)
    let first = try #require(try await content.fetch(.story(id)))
    let second = try #require(try await content.fetch(.story(id)))
    #expect(server.requests[1].value(forHTTPHeaderField: "If-None-Match") == "W/\"s1\"")
    #expect(!second.changed)
    #expect(second.data == first.data)
  }

  @Test func aFetchBypassesTheLocalUrlCache() async throws {
    let week = Data(#"{"week":"2026-W48","start_date":"2026-11-23","end_date":"2026-11-29","provisional":true,"stories":[]}"#.utf8)
    let weekServer = StubServer { _ in Reply(body: week) }
    _ = try await client(weekServer).fetch(.week("2026-W48"))
    #expect(weekServer.requests[0].cachePolicy == .reloadIgnoringLocalCacheData)

    let (storyServer, id) = try storyOrigin()
    _ = try await client(storyServer).fetch(.story(id))
    #expect(storyServer.requests[0].cachePolicy == .reloadIgnoringLocalCacheData)
  }
}
