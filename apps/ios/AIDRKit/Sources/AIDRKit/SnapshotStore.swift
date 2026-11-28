import Foundation

/// The last feed that decoded, as the sync API Today, Brief, Story and Settings
/// read. It is a thin view of `ContentCache` (`.feed`) kept until those
/// screens read the cache directly; new code uses ContentCache.
public struct SnapshotStore: Sendable {
  private let cache: ContentCache

  public init(directory: URL = ContentCache.defaultDirectory) {
    cache = ContentCache(directory: directory)
  }

  /// The file holding the feed; its modification date is when it was last confirmed current.
  public var fileURL: URL { cache.fileURL(.feed)! }

  /// The cached feed, or nil when there is none or it no longer decodes.
  public func load() -> Feed? {
    guard let entry = cache.read(.feed) else { return nil }
    return try? APIClient.decode(Feed.self, from: entry.data)
  }

  /// Saves bytes that already decoded as a `Feed`.
  public func save(_ data: Data) throws {
    try cache.write(data, meta: ContentMeta(fetchedAt: Date()), for: .feed)
  }
}
