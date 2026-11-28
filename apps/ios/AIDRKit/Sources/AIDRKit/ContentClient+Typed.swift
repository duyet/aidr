import Foundation

/// A decoded body and what the cache knows about it.
public struct Loaded<Value: Sendable>: Sendable {
  public var value: Value
  public var meta: ContentMeta
}

extension Loaded: Equatable where Value: Equatable {}

/// The feed and the story as values, so a screen never touches bytes. Every
/// reader of either goes through here: one cache, one request per key at a time.
extension ContentClient {
  /// The cached feed, whatever its age; nil when there is none or it no longer decodes.
  public func cachedFeed() -> Loaded<Feed>? { cachedValue(.feed) }

  /// The cached story, whatever its age.
  public func cachedStory(_ id: String) -> Loaded<Item>? { cachedValue(.story(id)) }

  /// The feed. `force` asks the server (a conditional request, so an unchanged
  /// feed costs a 304); otherwise a copy checked in the last two minutes is used as is.
  public func feed(force: Bool = false) async throws -> Loaded<Feed> {
    try await value(.feed, force: force)
  }

  /// A story, on the same terms as `feed(force:)` (a copy is fresh for ten minutes).
  public func story(_ id: String, force: Bool = false) async throws -> Loaded<Item> {
    try await value(.story(id), force: force)
  }

  private func cachedValue<Value: Decodable & Sendable>(_ key: ContentKey) -> Loaded<Value>? {
    guard let entry = cache.read(key), let value = try? APIClient.decode(Value.self, from: entry.data) else { return nil }
    return Loaded(value: value, meta: entry.meta)
  }

  private func value<Value: Decodable & Sendable>(_ key: ContentKey, force: Bool) async throws -> Loaded<Value> {
    guard let fetched = try await (force ? fetch(key) : load(key)) else { throw APIError.http(status: 404) }
    return Loaded(value: try APIClient.decode(Value.self, from: fetched.data), meta: fetched.meta)
  }
}
