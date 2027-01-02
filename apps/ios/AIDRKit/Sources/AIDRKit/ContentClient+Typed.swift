import Foundation

public struct Loaded<Value: Sendable>: Sendable {
  public var value: Value
  public var meta: ContentMeta
}

extension Loaded: Equatable where Value: Equatable {}

enum FeedRead: Hashable, Sendable {
  case saved
  case load(Lang)
  case fetch(Lang)
}

extension ContentClient {
  public func decodedFeed() -> Loaded<Feed>? { memoized(.feed) }

  public func savedFeed() async -> Loaded<Feed>? {
    if let decoded = decodedFeed() { return decoded }
    let this = self
    return try? await feedReads.run(.saved) { this.cachedFeed() }
  }

  public func cachedFeed() -> Loaded<Feed>? { cachedValue(.feed) }

  public func cachedStory(_ id: String) -> Loaded<Item>? { cachedValue(.story(id)) }

  /// `lang` is the reader's. A saved feed whose cards are all in the other language is asked for again at once.
  public func feed(lang: Lang = .en, force: Bool = false) async throws -> Loaded<Feed> {
    let saved = await savedFeed()
    let asks = force || saved?.value.lacksCards(in: lang) == true
    var copy = self
    copy.feedLang = lang
    let this = copy
    guard let loaded = try await feedReads.run(
      asks ? .fetch(lang) : .load(lang), { try await this.value(.feed, force: asks) as Loaded<Feed> })
    else { throw APIError.http(status: 404) }
    return loaded
  }

  public func story(_ id: String, force: Bool = false) async throws -> Loaded<Item> {
    try await value(.story(id), force: force)
  }

  public func cachedPapers() -> Loaded<PapersPage>? { cachedValue(.papers) }

  public func papers(force: Bool = false) async throws -> Loaded<PapersPage> {
    try await value(.papers, force: force)
  }

  public func cachedModelReleases(_ lang: Lang, filter: ModelFilter = .unfiltered) -> Loaded<ModelReleasesPage>? {
    cachedValue(.models(lang, filter))
  }

  public func modelReleases(_ lang: Lang, filter: ModelFilter = .unfiltered, force: Bool = false) async throws -> Loaded<ModelReleasesPage> {
    try await value(.models(lang, filter), force: force)
  }

  /// An older page. Not saved: the saved copy of a filter is its newest page only.
  public func olderModelReleases(_ lang: Lang, filter: ModelFilter, before: String) async throws -> ModelReleasesPage {
    let (body, response) = try await api.send(Self.modelsRequest(api, lang, filter: filter, before: before))
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else { throw APIError.http(status: status) }
    return try APIClient.decode(ModelReleasesPage.self, from: body)
  }

  /// Score against cost for one benchmark. Not cached: the model screen asks when it opens.
  public func modelPareto(benchmark: String, source: String, x: String) async throws -> ModelParetoChart {
    let data = try await api.get(
      "api/models/pareto",
      query: [
        URLQueryItem(name: "benchmark", value: benchmark),
        URLQueryItem(name: "source", value: source),
        URLQueryItem(name: "x", value: x),
      ])
    return try APIClient.decode(ModelParetoChart.self, from: data)
  }

  private func memoized<Value: Sendable>(_ key: ContentKey) -> Loaded<Value>? {
    cache.fileURL(key).flatMap { DecodedMemo.shared.loaded($0, as: Value.self) }
  }

  private func cachedValue<Value: Decodable & Sendable>(_ key: ContentKey) -> Loaded<Value>? {
    guard let url = cache.fileURL(key) else { return nil }
    let memo = DecodedMemo.shared
    if let hit = memo.loaded(url, as: Value.self) { return hit }
    let token = memo.token(url)
    guard let entry = cache.read(key), let value = try? memo.decode(Value.self, from: entry.data, for: url) else {
      return nil
    }
    let loaded = Loaded(value: value, meta: entry.meta)
    memo.store(loaded, url, token: token)
    return loaded
  }

  private func value<Value: Decodable & Sendable>(_ key: ContentKey, force: Bool) async throws -> Loaded<Value> {
    let memo = DecodedMemo.shared
    let url = cache.fileURL(key)
    if !force, !revalidates(key), let url, let hit = memo.loaded(url, as: Value.self),
      key.freshness(hit.meta, now: Date()) != .stale
    {
      return hit
    }
    let held = url.flatMap { memo.loaded($0, as: Value.self) }
    guard var fetched = try await (held != nil ? revalidate(key) : force ? fetch(key) : load(key)) else {
      throw APIError.http(status: 404)
    }
    if fetched.data.isEmpty {
      if let url, let hit = memo.loaded(url, as: Value.self) {
        let loaded = Loaded(value: hit.value, meta: fetched.meta)
        memo.store(loaded, url, token: memo.token(url))
        return loaded
      }
      guard let full = try await fetch(key) else { throw APIError.http(status: 404) }
      fetched = full
    }
    guard let url else { return Loaded(value: try APIClient.decode(Value.self, from: fetched.data), meta: fetched.meta) }
    if let hit = memo.loaded(url, as: Value.self), hit.meta.fetchedAt == fetched.meta.fetchedAt,
      hit.meta.etag == fetched.meta.etag
    {
      return Loaded(value: hit.value, meta: fetched.meta)
    }
    let token = memo.token(url)
    let loaded = Loaded(value: try memo.decode(Value.self, from: fetched.data, for: url), meta: fetched.meta)
    memo.store(loaded, url, token: token)
    return loaded
  }
}
