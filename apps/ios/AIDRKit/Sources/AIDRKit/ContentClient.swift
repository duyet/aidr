import Foundation
import os

/// What a fetch returned: the server's bytes and what the cache now knows about them.
public struct ContentFetch: Sendable, Equatable {
  public var data: Data
  public var meta: ContentMeta
  /// False when the server answered 304 or sent the same bytes.
  public var changed: Bool
}

/// The network half of ContentCache: one conditional request per key.
///
/// - Sends `If-None-Match` with the stored ETag, so an unchanged body costs a
///   304 and no download; the entry is touched, not rewritten.
/// - One request per key at a time: a second caller awaits the first.
/// - A body is kept only when it decodes, so a bad deploy never replaces a good copy.
/// - Always asks for one explicit language (`APIClient.neutralLang`), the form
///   the origin caches publicly.
public struct ContentClient: Sendable {
  public let api: APIClient
  public let cache: ContentCache
  /// The feed and stories are never "fresh", so every `load` asks the server.
  let alwaysRevalidate: Bool
  private let flights = Flights<ContentKey, ContentFetch?>()
  /// Reads of the decoded feed, so callers at the same moment share one decode.
  let feedReads = Flights<FeedRead, Loaded<Feed>?>()

  public init(api: APIClient = APIClient(), cache: ContentCache = ContentCache(), alwaysRevalidate: Bool = false) {
    self.api = api
    self.cache = cache
    self.alwaysRevalidate = alwaysRevalidate
  }

  /// The client the app shares: the production origin, or AIDR_API_BASE (the UI
  /// tests point it at an unreachable one to prove the cache paints offline).
  /// With that override every read of the feed or a story asks the origin, so
  /// a relaunch seconds after an online run still finds out it is offline
  /// instead of trusting a copy checked a moment ago. The App Store fixture
  /// keeps its own cache, so a copy of the live feed never paints.
  public static let live = ContentClient(
    api: RefreshJob.defaultClient(),
    cache: AppStoreFixture.isRequested ? ContentCache(directory: AppStoreFixture.cacheDirectory) : ContentCache(),
    alwaysRevalidate: ProcessInfo.processInfo.environment["AIDR_API_BASE"] != nil)

  /// The cached entry, whatever its age.
  public func cached(_ key: ContentKey) -> ContentEntry? { cache.read(key) }

  /// Asks the server about `key` and updates the cache. Nil when the server has
  /// no such page (404 on a day or a week). Throws on the network or any other status.
  public func fetch(_ key: ContentKey) async throws -> ContentFetch? {
    let this = self
    return try await flights.run(key) { try await this.download(key) }
  }

  /// The cached entry when it is still fresh, else a fetch. A failed fetch with
  /// a cached entry returns the entry: the reader keeps what they have.
  public func load(_ key: ContentKey, now: Date = Date()) async throws -> ContentFetch? {
    if !revalidates(key), let entry = cache.read(key), key.freshness(entry.meta, now: now) != .stale {
      return ContentFetch(data: entry.data, meta: entry.meta, changed: false)
    }
    return try await fetch(key)
  }

  /// True when `key` is asked about on every read (`alwaysRevalidate`).
  func revalidates(_ key: ContentKey) -> Bool {
    alwaysRevalidate && (key.kind == .feed || key.kind == .story)
  }

  // MARK: Private

  private func download(_ key: ContentKey) async throws -> ContentFetch? {
    let existing = cache.read(key)
    var request = Self.request(api, key)
    if let etag = existing?.meta.etag { request.setValue(etag, forHTTPHeaderField: "If-None-Match") }
    let (body, response) = try await api.send(request)
    let http = response as? HTTPURLResponse
    let status = http?.statusCode ?? 0
    let now = Date()
    switch status {
    case 304:
      guard let existing else { throw APIError.http(status: status) }
      cache.touch(key, validatedAt: now)
      var meta = existing.meta
      meta.validatedAt = now
      return ContentFetch(data: existing.data, meta: meta, changed: false)
    case 404 where key.mayBeMissing:
      return nil
    case 200..<300:
      let provisional = try Self.validate(key, body)
      let meta = ContentMeta(
        fetchedAt: now, etag: http?.value(forHTTPHeaderField: "ETag"), provisional: provisional)
      try? cache.write(body, meta: meta, for: key)
      return ContentFetch(data: body, meta: meta, changed: existing?.data != body)
    default:
      throw APIError.http(status: status)
    }
  }

  static func request(_ api: APIClient, _ key: ContentKey) -> URLRequest {
    var request: URLRequest
    switch key {
    case .feed:
      request = api.urlRequest(
        "api/feed", query: [URLQueryItem(name: "days", value: "3"), APIClient.neutralLang])
    case .story(let id):
      request = api.urlRequest("api/story/\(id.prefix(8))", query: [APIClient.neutralLang])
    case .day(let date, let lang):
      request = api.urlRequest("date/\(date).md", query: [URLQueryItem(name: "lang", value: lang.rawValue)])
      request.setValue("text/markdown", forHTTPHeaderField: "Accept")
    case .week(let week):
      request = api.urlRequest("api/week/\(week)")
    case .month(let month):
      request = api.urlRequest("api/calendar", query: [URLQueryItem(name: "month", value: month)])
    }
    return request
  }

  /// Throws when the body is not what the key promises. True for a provisional week.
  static func validate(_ key: ContentKey, _ body: Data) throws -> Bool {
    switch key {
    case .feed: _ = try APIClient.decode(Feed.self, from: body)
    case .story: _ = try APIClient.decode(Item.self, from: body)
    case .month: _ = try JSONDecoder().decode(ArchiveMonth.self, from: body)  // explicit snake_case keys
    case .week: return try APIClient.decode(ArchiveWeekEdition.self, from: body).isProvisional
    case .day:
      guard String(data: body, encoding: .utf8) != nil else { throw CocoaError(.fileReadInapplicableStringEncoding) }
    }
    return false
  }
}

extension ContentKey {
  /// A day or a week the archive has no edition for answers 404, which is an answer.
  var mayBeMissing: Bool {
    switch self {
    case .day, .week: true
    default: false
    }
  }
}

/// One task per key in flight; a caller that arrives meanwhile awaits it. The
/// work runs off the caller's actor.
final class Flights<Key: Hashable & Sendable, Output: Sendable>: @unchecked Sendable {
  private let tasks = OSAllocatedUnfairLock(initialState: [Key: Task<Output, Error>]())

  func run(_ key: Key, _ work: @escaping @Sendable () async throws -> Output) async throws -> Output {
    let task = tasks.withLock { (all: inout [Key: Task<Output, Error>]) -> Task<Output, Error> in
      if let running = all[key] { return running }
      let created = Task { [self] in
        defer { tasks.withLock { $0[key] = nil } }
        return try await work()
      }
      all[key] = created
      return created
    }
    return try await task.value
  }
}
