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
  /// One flight per key and kind of ask: a request that does not need the saved body
  /// must not hand a caller that does an empty one.
  private struct Flight: Hashable, Sendable {
    var key: ContentKey
    var body: Bool
    var constrained: Bool
  }
  private let flights = Flights<Flight, ContentFetch?>()
  /// Reads of the decoded feed, so callers at the same moment share one decode.
  let feedReads = Flights<FeedRead, Loaded<Feed>?>()

  public init(api: APIClient = APIClient(), cache: ContentCache = ContentCache(), alwaysRevalidate: Bool = false) {
    self.api = api
    self.cache = cache
    self.alwaysRevalidate = alwaysRevalidate
  }

  /// The client the app shares: the production origin. Under the Debug-only
  /// AIDR_OFFLINE hook (the UI tests prove the cache paints offline) every
  /// read of the feed or a story asks the origin, so a relaunch seconds after
  /// an online run still finds out it is offline instead of trusting a copy
  /// checked a moment ago. The App Store fixture keeps its own cache, so a
  /// copy of the live feed never paints.
  public static let live = ContentClient(
    api: RefreshJob.defaultClient(),
    cache: DebugHooks.fixtureCacheDirectory.map { ContentCache(directory: $0) } ?? ContentCache(),
    alwaysRevalidate: DebugHooks.offline())

  /// The cached entry, whatever its age.
  public func cached(_ key: ContentKey) -> ContentEntry? { cache.read(key) }

  /// Asks the server about `key` and updates the cache. Nil when the server has
  /// no such page (404 on a day or a week). Throws on the network or any other status.
  /// `allowsConstrained: false` keeps the request off Low Data Mode, for work the reader did not ask for.
  public func fetch(_ key: ContentKey, allowsConstrained: Bool = true) async throws -> ContentFetch? {
    try await fetch(key, body: true, allowsConstrained: allowsConstrained)
  }

  /// Like `fetch`, but a 304 answers with an empty `data` instead of reading the saved
  /// body back: for a caller that holds the decoded copy already.
  func revalidate(_ key: ContentKey) async throws -> ContentFetch? {
    try await fetch(key, body: false, allowsConstrained: true)
  }

  private func fetch(_ key: ContentKey, body: Bool, allowsConstrained: Bool) async throws -> ContentFetch? {
    let this = self
    let flight = Flight(key: key, body: body, constrained: allowsConstrained)
    return try await flights.run(flight) { try await this.download(key, body: body, allowsConstrained: allowsConstrained) }
  }

  /// The cached entry when it is still fresh, else a fetch. A failed fetch with
  /// a cached entry returns the entry: the reader keeps what they have.
  public func load(_ key: ContentKey, now: Date = Date(), allowsConstrained: Bool = true) async throws -> ContentFetch? {
    if !revalidates(key), let entry = cache.read(key), key.freshness(entry.meta, now: now) != .stale {
      return ContentFetch(data: entry.data, meta: entry.meta, changed: false)
    }
    return try await fetch(key, allowsConstrained: allowsConstrained)
  }

  /// True when `key` is asked about on every read (`alwaysRevalidate`).
  func revalidates(_ key: ContentKey) -> Bool {
    alwaysRevalidate && (key.kind == .feed || key.kind == .story)
  }

  // MARK: Private

  private func download(_ key: ContentKey, body wantsBody: Bool, allowsConstrained: Bool) async throws -> ContentFetch? {
    let existing = cache.readMeta(key)
    var request = Self.request(api, key)
    request.allowsConstrainedNetworkAccess = allowsConstrained
    if let etag = existing?.etag { request.setValue(etag, forHTTPHeaderField: "If-None-Match") }
    let (body, response) = try await api.send(request)
    let http = response as? HTTPURLResponse
    let status = http?.statusCode ?? 0
    let now = Date()
    switch status {
    case 304:
      let saved = wantsBody ? cache.read(key) : nil
      guard let known = wantsBody ? saved?.meta : existing else { throw APIError.http(status: status) }
      cache.touch(key, validatedAt: now)
      var meta = known
      meta.validatedAt = now
      return ContentFetch(data: saved?.data ?? Data(), meta: meta, changed: false)
    case 404 where key.mayBeMissing:
      return nil
    case 200..<300:
      let (provisional, remember) = try Self.validate(key, body, at: cache.fileURL(key))
      let meta = ContentMeta(
        fetchedAt: now, etag: http?.value(forHTTPHeaderField: "ETag"), provisional: provisional)
      // The same ETag is the same body; only a missing one makes the old bytes worth reading.
      let changed: Bool
      if let old = existing?.etag, let new = meta.etag { changed = old != new } else { changed = cache.read(key)?.data != body }
      if (try? cache.write(body, meta: meta, for: key)) != nil { remember?(meta) }
      return ContentFetch(data: body, meta: meta, changed: changed)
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
    case .papers:
      // Language-neutral: the origin caches it publicly with no `lang`.
      request = api.urlRequest("api/papers", query: [URLQueryItem(name: "limit", value: String(PapersPage.limit))])
    case .models(let lang):
      request = api.urlRequest(
        "api/models",
        query: [URLQueryItem(name: "lang", value: lang.rawValue), URLQueryItem(name: "days", value: String(ModelReleasesPage.window))])
    }
    return request
  }

  /// Throws when the body is not what the key promises. Says whether a week is
  /// provisional, and hands back what keeps the decoded feed or story in
  /// `DecodedMemo` once the body is on disk, so the reader does not decode it again.
  static func validate(
    _ key: ContentKey, _ body: Data, at url: URL?
  ) throws -> (provisional: Bool, remember: (@Sendable (ContentMeta) -> Void)?) {
    switch key {
    case .feed: return (false, try decoded(Feed.self, body, at: url))
    case .story: return (false, try decoded(Item.self, body, at: url))
    case .month: _ = try JSONDecoder().decode(ArchiveMonth.self, from: body)  // explicit snake_case keys
    case .week: return (try APIClient.decode(ArchiveWeekEdition.self, from: body).isProvisional, nil)
    case .papers: return (false, try decoded(PapersPage.self, body, at: url))
    case .models: return (false, try decoded(ModelReleasesPage.self, body, at: url))
    case .day:
      guard String(data: body, encoding: .utf8) != nil else { throw CocoaError(.fileReadInapplicableStringEncoding) }
    }
    return (false, nil)
  }

  private static func decoded<Value: Decodable & Sendable>(
    _ type: Value.Type, _ body: Data, at url: URL?
  ) throws -> (@Sendable (ContentMeta) -> Void)? {
    guard let url else {
      _ = try APIClient.decode(type, from: body)
      return nil
    }
    let value = try DecodedMemo.shared.decode(type, from: body, for: url)
    return { meta in
      let memo = DecodedMemo.shared
      memo.store(Loaded(value: value, meta: meta), url, token: memo.token(url))
    }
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
