import Foundation
import os

public enum ContentKey: Hashable, Sendable {
  case feed
  case story(String)
  case day(String, Lang)
  case week(String)
  case month(String)
  case papers
  case models(Lang, ModelFilter = .unfiltered)

  enum Kind: String, CaseIterable {
    case feed, story, day, week, month, papers, models

    var isEvictable: Bool { self == .story || self == .day || self == .models }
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

  var fileName: String? {
    switch self {
    case .feed: return "feed"
    case .story(let id): return Self.safe(String(id.prefix(8)))
    case .day(let date, let lang): return Self.safe(date).map { "\(lang.rawValue)-\($0)" }
    case .week(let week): return Self.safe(week)
    case .month(let month): return Self.safe(month)
    case .papers: return "papers"
    case .models(let lang, let filter): return filter.cacheName.map { "\(lang.rawValue)-\($0)" } ?? lang.rawValue
    }
  }

  private static func safe(_ name: String) -> String? {
    guard !name.isEmpty, name.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") })
    else { return nil }
    return name
  }
}

public struct ContentMeta: Codable, Sendable, Equatable {
  public var fetchedAt: Date
  public var validatedAt: Date
  public var etag: String?
  public var provisional: Bool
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

public struct ContentInventory: Sendable, Equatable {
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

public enum Freshness: Sendable, Equatable {
  case fresh
  case stale
  case final
}

extension ContentKey {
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

  public func touch(_ key: ContentKey, validatedAt: Date) {
    guard let url = fileURL(key), FileManager.default.fileExists(atPath: url.path(percentEncoded: false)),
      let stamp = try? JSONEncoder().encode([validatedAt]),
      (try? stamp.write(to: Self.checkedURL(url), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    else { return }
    DecodedMemo.shared.validated(url, at: validatedAt)
  }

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

  public func contains(_ key: ContentKey) -> Bool {
    guard let url = fileURL(key) else { return false }
    return FileManager.default.fileExists(atPath: url.path(percentEncoded: false))
  }

  public func remove(_ key: ContentKey) {
    guard let url = fileURL(key) else { return }
    Self.removeFile(url)
  }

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

  public func clear() {
    try? FileManager.default.removeItem(at: directory)
    Self.evictableBytes.withLock { $0[directory.path(percentEncoded: false)] = nil }
    DecodedMemo.shared.forgetAll(under: directory)
  }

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
