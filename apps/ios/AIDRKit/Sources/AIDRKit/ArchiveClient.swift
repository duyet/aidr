import Foundation

/// A parsed value with what the cache knows about the bytes it came from.
public struct Stamped<Value: Sendable>: Sendable {
  public let value: Value
  public let meta: ContentMeta

  public init(value: Value, meta: ContentMeta) {
    self.value = value
    self.meta = meta
  }
}

/// Reads the archive from the public API through ContentCache.
///
/// - A day is /date/YYYY-MM-DD.md in one language.
/// - A week is /api/week/:week.
/// - A month is /api/calendar?month=.
/// - A story is /api/story/:id, by its 8-character id.
///
/// `cached*` read the disk and parse off the main actor; `fetch*` ask the
/// server (conditionally) and update the cache. Whether a copy still needs the
/// server is `ContentKey.freshness`.
public struct ArchiveClient: Sendable {
  public let content: ContentClient
  public var api: APIClient { content.api }

  public init(content: ContentClient) {
    self.content = content
  }

  public init(api: APIClient = APIClient(), cache: ContentCache = ContentCache()) {
    content = ContentClient(api: api, cache: cache)
  }

  // MARK: Days

  public func cachedDay(_ date: String, lang: Lang) async -> Stamped<ArchiveDay>? {
    guard let entry = content.cached(.day(date, lang)), let text = String(data: entry.data, encoding: .utf8)
    else { return nil }
    return Stamped(value: ArchiveDay.parse(markdown: text, date: date, lang: lang), meta: entry.meta)
  }

  /// The day from the network, or nil when the day has no edition (404).
  public func fetchDay(_ date: String, lang: Lang) async throws -> Stamped<ArchiveDay>? {
    guard let fetched = try await content.fetch(.day(date, lang)) else { return nil }
    guard let text = String(data: fetched.data, encoding: .utf8) else { throw CocoaError(.fileReadInapplicableStringEncoding) }
    return Stamped(value: ArchiveDay.parse(markdown: text, date: date, lang: lang), meta: fetched.meta)
  }

  // MARK: Weeks

  public func cachedWeek(_ week: String) async -> Stamped<ArchiveWeekEdition>? {
    guard let entry = content.cached(.week(week)),
      let edition = try? APIClient.decode(ArchiveWeekEdition.self, from: entry.data)
    else { return nil }
    return Stamped(value: edition, meta: entry.meta)
  }

  /// The week from the network, or nil when there is no such edition (404).
  public func fetchWeek(_ week: String) async throws -> Stamped<ArchiveWeekEdition>? {
    guard let fetched = try await content.fetch(.week(week)) else { return nil }
    return Stamped(value: try APIClient.decode(ArchiveWeekEdition.self, from: fetched.data), meta: fetched.meta)
  }

  // MARK: Months

  public func cachedMonth(_ month: String) async -> Stamped<ArchiveMonth>? {
    guard let entry = content.cached(.month(month)),
      let decoded = try? JSONDecoder().decode(ArchiveMonth.self, from: entry.data)
    else { return nil }
    return Stamped(value: decoded, meta: entry.meta)
  }

  public func fetchMonth(_ month: String) async throws -> Stamped<ArchiveMonth> {
    guard let fetched = try await content.fetch(.month(month)) else { throw APIError.http(status: 404) }
    return Stamped(value: try JSONDecoder().decode(ArchiveMonth.self, from: fetched.data), meta: fetched.meta)
  }

  // MARK: Stories

  public func cachedStory(_ id: String) async -> Item? {
    guard let entry = content.cached(.story(id)) else { return nil }
    return try? APIClient.decode(Item.self, from: entry.data)
  }

  /// The story, or nil when it could not be loaded. Its image is decoration, so
  /// a failure only leaves a row without one.
  public func loadStory(_ id: String) async -> Item? {
    guard let fetched = try? await content.fetch(.story(id)) else { return nil }
    return try? APIClient.decode(Item.self, from: fetched.data)
  }

  // MARK: Images

  /// The server-resized thumbnail of a story image (`ThumbURL`).
  public func thumbURL(itemId: String, image: String?) -> URL? {
    ThumbURL.url(base: api.base, itemId: itemId, image: image)
  }

  public func thumbURL(for item: Item) -> URL? {
    thumbURL(itemId: item.id, image: item.imageUrl)
  }
}
