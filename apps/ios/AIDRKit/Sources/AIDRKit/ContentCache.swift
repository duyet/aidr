import Foundation
import os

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
  /// /api/papers?limit=30 (both languages in each paper).
  case papers
  /// /api/models?lang=&days=14 (story titles are per language).
  case models(Lang)

  /// Directory under the cache root.
  enum Kind: String, CaseIterable {
    case feed, story, day, week, month, papers, models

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
    case .papers: .papers
    case .models: .models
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
    case .papers: return "papers"
    case .models(let lang): return lang.rawValue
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

  public static let currentSchema = 2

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

/// What is saved on this iPhone, by kind. A day counts once per language.
public struct ContentInventory: Sendable, Equatable {
  /// The last three days of stories, both languages in one file.
  public var hasFeed: Bool
  public var stories: Int
  public var days: Int
  public var weeks: Int
  public var months: Int

  public init(hasFeed: Bool = false, stories: Int = 0, days: Int = 0, weeks: Int = 0, months: Int = 0) {
    self.hasFeed = hasFeed
    self.stories = stories
    self.days = days
    self.weeks = weeks
    self.months = months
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
    case .papers, .models:
      // The browser may keep both for five minutes.
      return age < 300 ? .fresh : .stale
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
/// - A 304 writes only `<name>.checked` next to the file, the time the server
///   confirmed it, so the 0.8 MB feed is not rewritten to move one date.
/// - Decoded bodies stay in memory (`DecodedMemo`); every write, remove and
///   clear here forgets the file there.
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
    guard var entry = Self.parse(file), entry.meta.schema == ContentMeta.currentSchema else {
      Self.removeFile(url)
      return nil
    }
    if let checked = Self.checkedAt(url), checked > entry.meta.validatedAt {
      entry.meta.validatedAt = checked
    }
    if key.kind.isEvictable { markUsed(url) }
    return entry
  }

  public func write(_ data: Data, meta: ContentMeta, for key: ContentKey) throws {
    guard let url = fileURL(key) else { throw CocoaError(.fileWriteInvalidFileName) }
    try prepare(url.deletingLastPathComponent())
    let file = try Self.envelope(data, meta)
    try file.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    try? FileManager.default.removeItem(at: Self.checkedURL(url))
    DecodedMemo.shared.forget(url)
    if key.kind.isEvictable { evictIfOverLimit(adding: file.count) }
  }

  /// The server confirmed the body is current: 304, or an unchanged probe.
  /// The body and its meta line stay as they are; only the check time is written.
  public func touch(_ key: ContentKey, validatedAt: Date) {
    guard let url = fileURL(key), FileManager.default.fileExists(atPath: url.path(percentEncoded: false)),
      let stamp = try? JSONEncoder().encode([validatedAt]),
      (try? stamp.write(to: Self.checkedURL(url), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    else { return }
    DecodedMemo.shared.validated(url, at: validatedAt)
  }

  /// The meta line of the entry, without its body: enough to ask the server
  /// with the ETag. Nil on the same terms as `read`, except that an unreadable
  /// file is left for `read` to remove.
  public func readMeta(_ key: ContentKey) -> ContentMeta? {
    guard let url = fileURL(key), let handle = try? FileHandle(forReadingFrom: url) else { return nil }
    defer { try? handle.close() }
    var line = Data()
    while let chunk = try? handle.read(upToCount: 512), !chunk.isEmpty {
      if let newline = chunk.firstIndex(of: 0x0A) {
        line.append(chunk[chunk.startIndex..<newline])
        guard var meta = try? JSONDecoder().decode(ContentMeta.self, from: line), meta.schema == ContentMeta.currentSchema
        else { return nil }
        if let checked = Self.checkedAt(url), checked > meta.validatedAt { meta.validatedAt = checked }
        return meta
      }
      line.append(chunk)
    }
    return nil
  }

  /// True when a body is saved for `key`, whatever its age. Reads no bytes.
  public func contains(_ key: ContentKey) -> Bool {
    guard let url = fileURL(key) else { return false }
    return FileManager.default.fileExists(atPath: url.path(percentEncoded: false))
  }

  public func remove(_ key: ContentKey) {
    guard let url = fileURL(key) else { return }
    Self.removeFile(url)
  }

  /// Bytes on disk, for Settings.
  /// How many entries of each kind are saved, for Settings > Stored content.
  public func inventory() -> ContentInventory {
    func count(_ kind: ContentKey.Kind) -> Int {
      files(in: [kind]).filter { $0.url.pathExtension != Self.checkedExtension }.count
    }
    return ContentInventory(
      hasFeed: count(.feed) > 0, stories: count(.story), days: count(.day), weeks: count(.week),
      months: count(.month))
  }

  public func size() -> Int {
    files(in: ContentKey.Kind.allCases).reduce(0) { $0 + $1.size }
  }

  /// Everything, for Settings > Clear cache. The next launch paints from the network.
  public func clear() {
    try? FileManager.default.removeItem(at: directory)
    Self.evictableBytes.withLock { $0[directory.path(percentEncoded: false)] = nil }
    DecodedMemo.shared.forgetAll(under: directory)
  }

  /// Drops the oldest stories and days until they fit the limit.
  public func evict() {
    var entries = files(in: ContentKey.Kind.allCases.filter(\.isEvictable))
      .filter { $0.url.pathExtension != Self.checkedExtension }
    var total = entries.reduce(0) { $0 + $1.size }
    defer {
      let path = directory.path(percentEncoded: false)
      let kept = total
      Self.evictableBytes.withLock { $0[path] = kept }
    }
    guard total > evictableLimit else { return }
    entries.sort { $0.used < $1.used }
    for entry in entries where total > evictableLimit {
      if (try? FileManager.default.removeItem(at: entry.url)) != nil {
        total -= entry.size
        try? FileManager.default.removeItem(at: Self.checkedURL(entry.url))
        DecodedMemo.shared.forget(entry.url)
      }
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

  static let checkedExtension = "checked"

  /// What the stories and days in each cache folder weigh, as of the last scan
  /// plus what was written since, so a write scans the folders only once it
  /// may have crossed the limit, not after every story.
  private static let evictableBytes = OSAllocatedUnfairLock(initialState: [String: Int]())

  private func evictIfOverLimit(adding size: Int) {
    let path = directory.path(percentEncoded: false)
    let estimate = Self.evictableBytes.withLock { all -> Int? in
      guard let known = all[path] else { return nil }
      all[path] = known + size
      return known + size
    }
    if let estimate, estimate <= evictableLimit { return }
    evict()
  }

  /// A read counts as use for eviction, but a file used a moment ago is not
  /// written again: reads happen on the main actor.
  private func markUsed(_ url: URL) {
    let path = url.path(percentEncoded: false)
    let manager = FileManager.default
    if let modified = try? manager.attributesOfItem(atPath: path)[.modificationDate] as? Date,
      Date().timeIntervalSince(modified) < 60
    {
      return
    }
    try? manager.setAttributes([.modificationDate: Date()], ofItemAtPath: path)
  }

  static func checkedURL(_ url: URL) -> URL { url.appendingPathExtension(checkedExtension) }

  /// The last 304 for the file at `url`, if one came after its download.
  private static func checkedAt(_ url: URL) -> Date? {
    guard let data = try? Data(contentsOf: checkedURL(url)) else { return nil }
    return (try? JSONDecoder().decode([Date].self, from: data))?.first
  }

  private static func removeFile(_ url: URL) {
    try? FileManager.default.removeItem(at: url)
    try? FileManager.default.removeItem(at: checkedURL(url))
    DecodedMemo.shared.forget(url)
  }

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

  // Dates use the default strategy, the seconds Date itself stores. Converting
  // to seconds since 1970 rounds, so a fetchedAt read back from disk would no
  // longer equal the one the download returned.
  static func envelope(_ data: Data, _ meta: ContentMeta) throws -> Data {
    var out = try JSONEncoder().encode(meta)
    out.append(0x0A)
    out.append(data)
    return out
  }

  static func parse(_ file: Data) -> ContentEntry? {
    guard let newline = file.firstIndex(of: 0x0A) else { return nil }
    guard let meta = try? JSONDecoder().decode(ContentMeta.self, from: Data(file[file.startIndex..<newline])) else { return nil }
    return ContentEntry(data: Data(file[file.index(after: newline)...]), meta: meta)
  }
}
