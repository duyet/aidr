import Foundation
import os

public struct ContentFetch: Sendable, Equatable {
  public var data: Data
  public var meta: ContentMeta
  public var changed: Bool
}

public struct ContentClient: Sendable {
  public let api: APIClient
  public let cache: ContentCache
  let alwaysRevalidate: Bool
  /// The stories come in both languages whatever this is. The cards come only in this one.
  var feedLang: Lang = .en
  private struct Flight: Hashable, Sendable {
    var key: ContentKey
    var body: Bool
    var constrained: Bool
    var feedLang: Lang
  }
  private let flights = Flights<Flight, ContentFetch?>()
  let feedReads = Flights<FeedRead, Loaded<Feed>?>()

  public init(api: APIClient = APIClient(), cache: ContentCache = ContentCache(), alwaysRevalidate: Bool = false) {
    self.api = api
    self.cache = cache
    self.alwaysRevalidate = alwaysRevalidate
  }

  public static let live = ContentClient(
    api: RefreshJob.defaultClient(),
    cache: DebugHooks.fixtureCacheDirectory.map { ContentCache(directory: $0) } ?? ContentCache(),
    alwaysRevalidate: DebugHooks.offline())

  public func cached(_ key: ContentKey) -> ContentEntry? { cache.read(key) }

  public func fetch(_ key: ContentKey, allowsConstrained: Bool = true) async throws -> ContentFetch? {
    try await fetch(key, body: true, allowsConstrained: allowsConstrained)
  }

  func revalidate(_ key: ContentKey) async throws -> ContentFetch? {
    try await fetch(key, body: false, allowsConstrained: true)
  }

  private func fetch(_ key: ContentKey, body: Bool, allowsConstrained: Bool) async throws -> ContentFetch? {
    let this = self
    let flight = Flight(key: key, body: body, constrained: allowsConstrained, feedLang: feedLang)
    return try await flights.run(flight) { try await this.download(key, body: body, allowsConstrained: allowsConstrained) }
  }

  public func load(_ key: ContentKey, now: Date = Date(), allowsConstrained: Bool = true) async throws -> ContentFetch? {
    if !revalidates(key), let entry = cache.read(key), key.freshness(entry.meta, now: now) != .stale {
      return ContentFetch(data: entry.data, meta: entry.meta, changed: false)
    }
    return try await fetch(key, allowsConstrained: allowsConstrained)
  }

  func revalidates(_ key: ContentKey) -> Bool {
    alwaysRevalidate && (key.kind == .feed || key.kind == .story)
  }

  // MARK: Private

  private func download(_ key: ContentKey, body wantsBody: Bool, allowsConstrained: Bool) async throws -> ContentFetch? {
    let existing = cache.readMeta(key)
    var request = Self.request(api, key, feedLang: feedLang)
    // fetch means ask the server: a max-age copy in URLCache must not stand in for it
    request.cachePolicy = .reloadIgnoringLocalCacheData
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
      let (provisional, remember) = try Self.validate(key, body, at: cache.fileURL(key), saved: { cache.read(key)?.data })
      let meta = ContentMeta(
        fetchedAt: now, etag: http?.value(forHTTPHeaderField: "ETag"), provisional: provisional)
      let changed: Bool
      if let old = existing?.etag, let new = meta.etag { changed = old != new } else { changed = cache.read(key)?.data != body }
      if (try? cache.write(body, meta: meta, for: key)) != nil { remember?(meta) }
      return ContentFetch(data: body, meta: meta, changed: changed)
    default:
      throw APIError.http(status: status)
    }
  }

  static func request(_ api: APIClient, _ key: ContentKey, feedLang: Lang = .en) -> URLRequest {
    var request: URLRequest
    switch key {
    case .feed:
      request = api.urlRequest(
        "api/feed",
        query: [URLQueryItem(name: "days", value: "3"), URLQueryItem(name: "lang", value: feedLang.rawValue)])
    case .story(let id):
      // The full id when we hold it: an 8-character prefix is ambiguous when two stories share it.
      request = api.urlRequest("api/story/\(id.prefix(64))", query: [APIClient.neutralLang])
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
    case .models(let lang, let filter):
      request = modelsRequest(api, lang, filter: filter)
    }
    return request
  }

  /// The newest page when `before` is nil, else the page of days before it. The first page sends no `days`, which would ask for the old 14-day window.
  static func modelsRequest(_ api: APIClient, _ lang: Lang, filter: ModelFilter, before: String? = nil) -> URLRequest {
    var query = [
      URLQueryItem(name: "lang", value: lang.rawValue),
      URLQueryItem(name: "limit", value: String(ModelReleasesPage.pageLimit)),
    ] + filter.queryItems
    if let before { query.append(URLQueryItem(name: "before", value: before)) }
    return api.urlRequest("api/models", query: query)
  }

  static func validate(
    _ key: ContentKey, _ body: Data, at url: URL?, saved: () -> Data?
  ) throws -> (provisional: Bool, remember: (@Sendable (ContentMeta) -> Void)?) {
    switch key {
    case .feed:
      let (feed, remember) = try decoded(Feed.self, body, at: url)
      if feed.storyCount == 0, let old = saved(),
        let kept = try? APIClient.decode(Feed.self, from: old), kept.storyCount > 0
      {
        throw ContentError.feedLostItsStories
      }
      return (false, remember)
    case .story: return (false, try decoded(Item.self, body, at: url).remember)
    case .month: _ = try JSONDecoder().decode(ArchiveMonth.self, from: body)  // explicit snake_case keys
    case .week: return (try APIClient.decode(ArchiveWeekEdition.self, from: body).isProvisional, nil)
    case .papers: return (false, try decoded(PapersPage.self, body, at: url).remember)
    case .models: return (false, try decoded(ModelReleasesPage.self, body, at: url).remember)
    case .day:
      guard String(data: body, encoding: .utf8) != nil else { throw CocoaError(.fileReadInapplicableStringEncoding) }
    }
    return (false, nil)
  }

  private static func decoded<Value: Decodable & Sendable>(
    _ type: Value.Type, _ body: Data, at url: URL?
  ) throws -> (value: Value, remember: (@Sendable (ContentMeta) -> Void)?) {
    guard let url else {
      return (try APIClient.decode(type, from: body), nil)
    }
    let value = try DecodedMemo.shared.decode(type, from: body, for: url)
    return (
      value,
      { meta in
        let memo = DecodedMemo.shared
        memo.store(Loaded(value: value, meta: meta), url, token: memo.token(url))
      }
    )
  }
}

enum ContentError: Error, Equatable {
  case feedLostItsStories
}

extension ContentKey {
  var mayBeMissing: Bool {
    switch self {
    case .day, .week: true
    default: false
    }
  }
}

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
