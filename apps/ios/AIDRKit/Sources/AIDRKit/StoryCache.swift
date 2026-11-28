import Foundation

/// The story cache as the sync API StoryStore reads. It is a thin view of
/// `ContentCache` (`.story`, keyed by the first 8 characters of the id, so a
/// story opened from Today and from a Day page is one entry); new code uses
/// ContentCache.
public struct StoryCache: Sendable {
  private let cache: ContentCache

  public init(directory: URL = ContentCache.defaultDirectory) {
    cache = ContentCache(directory: directory)
  }

  /// The cached story, or nil when there is none or it no longer decodes.
  public func load(id: String) -> Item? {
    guard let entry = cache.read(.story(id)) else { return nil }
    return try? APIClient.decode(Item.self, from: entry.data)
  }

  /// When the cached copy was fetched.
  public func fetchedAt(id: String) -> Date? {
    cache.read(.story(id))?.meta.fetchedAt
  }

  /// Saves bytes that already decoded as an `Item`, and when they were fetched.
  public func save(_ data: Data, id: String, fetchedAt: Date = Date()) throws {
    try cache.write(data, meta: ContentMeta(fetchedAt: fetchedAt), for: .story(id))
  }
}

extension APIClient {
  /// GET /api/story/:id and the bytes it was decoded from, so a caller can
  /// cache exactly what the server sent.
  public func storyWithData(id: String) async throws -> (Item, Data) {
    let data = try await get("api/story/\(id)", query: [Self.neutralLang])
    return (try Self.decode(Item.self, from: data), data)
  }
}
