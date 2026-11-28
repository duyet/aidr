import Foundation

/// What the app keeps on disk, by name. One case per server resource.
///
/// Bodies are the server's own bytes. Language is part of a key only where the
/// server file is per language (the day twin); the feed, a story, a week and a
/// month carry both languages and the reader's language is applied at read
/// time, so a language switch never reads a stale copy.
public enum ContentKey: Hashable, Sendable {
  /// /api/feed?days=3 (the body holds both languages).
  case feed
  /// /api/story/:id. Keyed by the first 8 characters, so the 64-character id
  /// from the feed and the 8-character id from an archive page share one entry.
  case story(String)
  /// /date/YYYY-MM-DD.md?lang=
  case day(String, Lang)
  /// /api/week/YYYY-Www
  case week(String)
  /// /api/calendar?month=YYYY-MM
  case month(String)

  /// Directory under the cache root.
  enum Kind: String, CaseIterable {
    case feed, story, day, week, month

    /// Stories and days are the ones that grow without bound.
    var isEvictable: Bool { self == .story || self == .day }
  }

  var kind: Kind {
    switch self {
    case .feed: .feed
    case .story: .story
    case .day: .day
    case .week: .week
    case .month: .month
    }
  }

  /// The file name, or nil when a name could reach outside the folder.
  var fileName: String? {
    switch self {
    case .feed: return "feed"
    case .story(let id): return Self.safe(String(id.prefix(8)))
    case .day(let date, let lang): return Self.safe(date).map { "\(lang.rawValue)-\($0)" }
    case .week(let week): return Self.safe(week)
    case .month(let month): return Self.safe(month)
    }
  }

  /// Ids and dates are letters, digits and dashes. Anything else is refused.
  private static func safe(_ name: String) -> String? {
    guard !name.isEmpty, name.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") })
    else { return nil }
    return name
  }
}

/// When a body was fetched and how to ask the server whether it changed.
public struct ContentMeta: Codable, Sendable, Equatable {
  /// When the bytes were downloaded.
  public var fetchedAt: Date
  /// The last time the server confirmed them: a 200, a 304, or a new fetch.
  public var validatedAt: Date
  public var etag: String?
  /// True for a week that was still the live ranking when it was fetched.
  public var provisional: Bool
  /// Bumped when the stored shape stops being readable; older entries are dropped.
  public var schema: Int

  public static let currentSchema = 1

  public init(
    fetchedAt: Date, validatedAt: Date? = nil, etag: String? = nil, provisional: Bool = false,
    schema: Int = ContentMeta.currentSchema
  ) {
    self.fetchedAt = fetchedAt
    self.validatedAt = validatedAt ?? fetchedAt
    self.etag = etag
    self.provisional = provisional
    self.schema = schema
  }
}

public struct ContentEntry: Sendable, Equatable {
  public var data: Data
  public var meta: ContentMeta
}

/// What to do with an entry now.
public enum Freshness: Sendable, Equatable {
  /// Use it, no network.
  case fresh
  /// Show it and ask the server whether it changed.
  case stale
  /// It will never change: no network, ever.
  case final
}

extension ContentKey {
  /// One rule per kind, pure, so the freezing cases are testable with a clock.
  public func freshness(_ meta: ContentMeta, now: Date) -> Freshness {
    let age = now.timeIntervalSince(meta.validatedAt)
    switch self {
    case .feed:
      // The edge keeps the feed for two minutes.
      return age < 120 ? .fresh : .stale
    case .story:
      return age < 600 ? .fresh : .stale
    case .day(let date, _):
      return ArchiveCalendar.isFinalDay(date, fetchedAt: meta.fetchedAt) ? .final : .stale
    case .week(let week):
      return ArchiveCalendar.isFinalWeek(week, fetchedAt: meta.fetchedAt, provisional: meta.provisional) ? .final : .stale
    case .month(let month):
      if let last = ArchiveCalendar.monthDates(month).last, let edge = ArchiveCalendar.settleInstant(day: last),
        meta.fetchedAt >= edge
      {
        return .final
      }
      let current = month == ArchiveCalendar.month(of: ArchiveCalendar.today(now))
      return current && age < 300 ? .fresh : .stale
    }
  }
}

/// Everything the app keeps from the server, in one place.
///
/// - One file per key: `<root>/<kind>/<name>`. A file is a one-line JSON
///   `ContentMeta`, a newline, then the body, written atomically, so the bytes
///   and what is known about them never disagree.
/// - Root: Application Support/AIDR/content/v1, excluded from backup (it can
///   all be fetched again), readable after the first unlock.
/// - Stories and days are capped (oldest first, reads count as use); the feed,
///   weeks and months are small and stay.
///
/// A value type over the file system: calls are synchronous, so decode and read
/// from a background context when the body is large.
public struct ContentCache: Sendable {
  public static let defaultEvictableLimit = 40 * 1024 * 1024

  public let directory: URL
  let evictableLimit: Int

  public init(directory: URL = ContentCache.defaultDirectory, evictableLimit: Int = ContentCache.defaultEvictableLimit) {
    self.directory = directory
    self.evictableLimit = evictableLimit
  }

  public static var defaultDirectory: URL {
    URL.applicationSupportDirectory.appending(path: "AIDR/content/v1", directoryHint: .isDirectory)
  }

  public func fileURL(_ key: ContentKey) -> URL? {
    key.fileName.map { directory.appending(path: "\(key.kind.rawValue)/\($0)") }
  }

  /// The entry, or nil when there is none, it is unreadable, or it is from an
  /// older schema. An unreadable file is removed.
  public func read(_ key: ContentKey) -> ContentEntry? {
    guard let url = fileURL(key), let file = try? Data(contentsOf: url) else { return nil }
    guard let entry = Self.parse(file), entry.meta.schema == ContentMeta.currentSchema else {
      try? FileManager.default.removeItem(at: url)
      return nil
    }
    if key.kind.isEvictable {
      try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path(percentEncoded: false))
    }
    return entry
  }

  public func write(_ data: Data, meta: ContentMeta, for key: ContentKey) throws {
    guard let url = fileURL(key) else { throw CocoaError(.fileWriteInvalidFileName) }
    try prepare(url.deletingLastPathComponent())
    try Self.envelope(data, meta).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    if key.kind.isEvictable { evict() }
  }

  /// The server confirmed the body is current: 304, or an unchanged probe.
  public func touch(_ key: ContentKey, validatedAt: Date) {
    guard var entry = read(key) else { return }
    entry.meta.validatedAt = validatedAt
    try? write(entry.data, meta: entry.meta, for: key)
  }

  public func remove(_ key: ContentKey) {
    guard let url = fileURL(key) else { return }
    try? FileManager.default.removeItem(at: url)
  }

  /// Bytes on disk, for Settings.
  public func size() -> Int {
    files(in: ContentKey.Kind.allCases).reduce(0) { $0 + $1.size }
  }

  /// Everything, for Settings > Clear cache. The next launch paints from the network.
  public func clear() {
    try? FileManager.default.removeItem(at: directory)
  }

  /// Drops the oldest stories and days until they fit the limit.
  public func evict() {
    var entries = files(in: ContentKey.Kind.allCases.filter(\.isEvictable))
    var total = entries.reduce(0) { $0 + $1.size }
    guard total > evictableLimit else { return }
    entries.sort { $0.used < $1.used }
    for entry in entries where total > evictableLimit {
      if (try? FileManager.default.removeItem(at: entry.url)) != nil { total -= entry.size }
    }
  }

  /// Files the previous layout wrote (feed.json, archive/, Caches stories/).
  /// Called once at launch; nothing is migrated, the content is fetched again.
  public static func removeLegacyFiles() {
    let manager = FileManager.default
    let support = URL.applicationSupportDirectory.appending(path: "AIDR", directoryHint: .isDirectory)
    for url in [
      support.appending(path: "feed.json"), support.appending(path: "archive", directoryHint: .isDirectory),
      URL.cachesDirectory.appending(path: "AIDR/stories", directoryHint: .isDirectory),
    ] {
      try? manager.removeItem(at: url)
    }
  }

  // MARK: Private

  private struct File {
    var url: URL
    var size: Int
    var used: Date
  }

  private func files(in kinds: [ContentKey.Kind]) -> [File] {
    var out: [File] = []
    let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey]
    for kind in kinds {
      let folder = directory.appending(path: kind.rawValue, directoryHint: .isDirectory)
      guard let urls = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys) else {
        continue
      }
      for url in urls {
        let values = try? url.resourceValues(forKeys: Set(keys))
        out.append(File(url: url, size: values?.fileSize ?? 0, used: values?.contentModificationDate ?? .distantPast))
      }
    }
    return out
  }

  private func prepare(_ folder: URL) throws {
    let manager = FileManager.default
    if !manager.fileExists(atPath: directory.path(percentEncoded: false)) {
      try manager.createDirectory(at: directory, withIntermediateDirectories: true)
      var root = directory
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? root.setResourceValues(values)
    }
    try manager.createDirectory(at: folder, withIntermediateDirectories: true)
  }

  private static func encoder() -> JSONEncoder {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .secondsSince1970
    return encoder
  }

  static func envelope(_ data: Data, _ meta: ContentMeta) throws -> Data {
    var out = try encoder().encode(meta)
    out.append(0x0A)
    out.append(data)
    return out
  }

  static func parse(_ file: Data) -> ContentEntry? {
    guard let newline = file.firstIndex(of: 0x0A) else { return nil }
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    guard let meta = try? decoder.decode(ContentMeta.self, from: Data(file[file.startIndex..<newline])) else { return nil }
    return ContentEntry(data: Data(file[file.index(after: newline)...]), meta: meta)
  }
}
