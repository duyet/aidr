import Foundation

/// A decoded body and what the cache knows about it.
public struct Loaded<Value: Sendable>: Sendable {
  public var value: Value
  public var meta: ContentMeta
}

extension Loaded: Equatable where Value: Equatable {}

/// How a caller reads the feed; callers of the same kind share one read.
enum FeedRead: Hashable, Sendable {
  case saved, load, fetch
}

/// The feed and the story as values, so a screen never touches bytes. Every
/// reader of either goes through here: one cache, one request per key at a
/// time, and one decode per body. A decoded body stays in memory
/// (`DecodedMemo`): a store SwiftUI builds again, a return to the app and a
/// 304 all reuse it.
extension ContentClient {
  /// The feed when this process has decoded it already. Never reads the disk,
  /// so a store built on the main actor can paint with it at once.
  public func decodedFeed() -> Loaded<Feed>? { memoized(.feed) }

  /// The saved feed, whatever its age: from memory, else read and decoded off
  /// the main actor, one decode for every caller meanwhile. Nil when there is
  /// none or it no longer decodes.
  public func savedFeed() async -> Loaded<Feed>? {
    if let decoded = decodedFeed() { return decoded }
    let this = self
    return try? await feedReads.run(.saved) { this.cachedFeed() }
  }

  /// The saved feed, whatever its age, read on the calling thread when this
  /// process has not decoded it yet. A screen uses `decodedFeed` and `savedFeed`.
  public func cachedFeed() -> Loaded<Feed>? { cachedValue(.feed) }

  /// The cached story, whatever its age. Small, so a pager page reads it at
  /// once and paints its first frame with it.
  public func cachedStory(_ id: String) -> Loaded<Item>? { cachedValue(.story(id)) }

  /// The feed. `force` asks the server (a conditional request, so an unchanged
  /// feed costs a 304); otherwise a copy checked in the last two minutes is used
  /// as is. The saved feed is decoded first, so a 304 reuses it.
  public func feed(force: Bool = false) async throws -> Loaded<Feed> {
    _ = await savedFeed()
    let this = self
    guard let loaded = try await feedReads.run(force ? .fetch : .load, { try await this.value(.feed, force: force) as Loaded<Feed> })
    else { throw APIError.http(status: 404) }
    return loaded
  }

  /// A story, on the same terms as `feed(force:)` (a copy is fresh for ten minutes).
  public func story(_ id: String, force: Bool = false) async throws -> Loaded<Item> {
    try await value(.story(id), force: force)
  }

  /// The saved paper picks, whatever their age. Small, so a screen paints with it at once.
  public func cachedPapers() -> Loaded<PapersPage>? { cachedValue(.papers) }

  /// The paper picks, on the same terms as `feed(force:)` (a copy is fresh for five minutes).
  public func papers(force: Bool = false) async throws -> Loaded<PapersPage> {
    try await value(.papers, force: force)
  }

  /// The saved model releases in `lang`, whatever their age.
  public func cachedModelReleases(_ lang: Lang) -> Loaded<ModelReleasesPage>? { cachedValue(.models(lang)) }

  /// The model releases of the last 14 days in `lang` (a copy is fresh for five minutes).
  public func modelReleases(_ lang: Lang, force: Bool = false) async throws -> Loaded<ModelReleasesPage> {
    try await value(.models(lang), force: force)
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

  /// A fresh copy in memory costs nothing; a fetch that returned the bytes
  /// already decoded (a 304, a fresh copy on disk) reuses them with the new meta.
  private func value<Value: Decodable & Sendable>(_ key: ContentKey, force: Bool) async throws -> Loaded<Value> {
    let memo = DecodedMemo.shared
    let url = cache.fileURL(key)
    if !force, !revalidates(key), let url, let hit = memo.loaded(url, as: Value.self),
      key.freshness(hit.meta, now: Date()) != .stale
    {
      return hit
    }
    // With the decoded copy in hand a 304 need not read the saved body back.
    let held = url.flatMap { memo.loaded($0, as: Value.self) }
    guard var fetched = try await (held != nil ? revalidate(key) : force ? fetch(key) : load(key)) else {
      throw APIError.http(status: 404)
    }
    if fetched.data.isEmpty {
      // A 304: the server still has the copy held in memory, so keep its value
      // under the new meta. If it was dropped meanwhile, read the saved body after all.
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
