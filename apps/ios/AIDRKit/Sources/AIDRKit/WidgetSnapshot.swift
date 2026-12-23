import Foundation

/// One post the widget can draw. The title and preview are already in the reader's language.
/// The timeline is which list this row belongs to, not a field on the row.
/// Every field after `title` is optional, so a file an older app wrote still decodes.
public struct WidgetHeadline: Codable, Equatable, Sendable, Identifiable {
  public var id: String
  public var title: String
  /// The short summary under the title. Nil when the post has none, or when it repeats the title.
  public var preview: String?
  /// The post's picture, already a URL the widget can load. Nil when the post has none.
  public var image: String?
  /// Where the story comes from: "metr.org". For a model, who made it.
  public var source: String?
  /// The day of a paper or a model release: "2026-12-23".
  public var date: String?
  /// The square logo of a model's maker.
  public var logo: String?
  /// "API" or "Open Weight".
  public var kind: String?
  /// The model's best Intelligence Index score.
  public var score: Int?

  public init(
    id: String, title: String, preview: String? = nil, image: String? = nil, source: String? = nil,
    date: String? = nil, logo: String? = nil, kind: String? = nil, score: Int? = nil
  ) {
    self.id = id
    self.title = title
    self.preview = preview
    self.image = image
    self.source = source
    self.date = date
    self.logo = logo
    self.kind = kind
    self.score = score
  }
}

/// What the widget says about a whole timeline: its language, its day, and how fresh it is.
public struct WidgetEdition: Codable, Equatable, Sendable {
  public var lang: Lang
  /// The edition's day: "2026-12-23". Nil for models, which have no edition.
  public var date: String?
  public var updatedAt: Date?
  /// Every story of the day, the same number the Today header shows.
  public var count: Int?

  public init(lang: Lang, date: String? = nil, updatedAt: Date? = nil, count: Int? = nil) {
    self.lang = lang
    self.date = date
    self.updatedAt = updatedAt
    self.count = count
  }
}

/// The three Today timelines, capped so the widget file stays a list of titles.
public struct WidgetSnapshot: Codable, Equatable, Sendable {
  public static let limit = 6

  public var news: [WidgetHeadline]
  public var papers: [WidgetHeadline]
  public var models: [WidgetHeadline]
  /// By `TodayTimeline.rawValue`. Empty in a file an older app wrote.
  private var editions: [String: WidgetEdition]

  public init(
    news: [WidgetHeadline] = [], papers: [WidgetHeadline] = [], models: [WidgetHeadline] = []
  ) {
    self.news = news
    self.papers = papers
    self.models = models
    editions = [:]
  }

  public func edition(_ timeline: TodayTimeline) -> WidgetEdition? { editions[timeline.rawValue] }

  public func headlines(_ timeline: TodayTimeline) -> [WidgetHeadline] {
    switch timeline {
    case .news: news
    case .papers: papers
    case .models: models
    }
  }

  /// Keeps the other timelines. A loaded empty list replaces a stale one.
  public func replacing(
    _ timeline: TodayTimeline, with items: [WidgetHeadline], edition: WidgetEdition? = nil
  ) -> WidgetSnapshot {
    var copy = self
    copy.editions[timeline.rawValue] = edition
    let clipped = Array(items.prefix(Self.limit))
    switch timeline {
    case .news: copy.news = clipped
    case .papers: copy.papers = clipped
    case .models: copy.models = clipped
    }
    return copy
  }

  enum CodingKeys: String, CodingKey { case news, papers, models, editions }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    news = try c.decodeIfPresent([WidgetHeadline].self, forKey: .news) ?? []
    papers = try c.decodeIfPresent([WidgetHeadline].self, forKey: .papers) ?? []
    models = try c.decodeIfPresent([WidgetHeadline].self, forKey: .models) ?? []
    editions = (try? c.decodeIfPresent([String: WidgetEdition].self, forKey: .editions)) ?? [:]
  }
}

/// `widget-snapshot.json` in the app group. The widget reads this file and does not fetch.
public enum WidgetSnapshotFile {
  public static let groupID = "group.oneni.aidr.app"
  public static let fileName = "widget-snapshot.json"

  public static func fileURL(_ fileManager: FileManager = .default) -> URL? {
    fileManager.containerURL(forSecurityApplicationGroupIdentifier: groupID)?
      .appendingPathComponent(fileName)
  }

  public static func decode(_ data: Data) -> WidgetSnapshot? {
    try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
  }

  public static func encode(_ snapshot: WidgetSnapshot) -> Data? {
    try? JSONEncoder().encode(snapshot)
  }

  public static func load(_ fileManager: FileManager = .default) -> WidgetSnapshot? {
    guard let url = fileURL(fileManager), let data = try? Data(contentsOf: url) else { return nil }
    return decode(data)
  }

  /// No-ops when the app group container is missing (Debug is unsigned and has no entitlement).
  public static func save(
    _ timeline: TodayTimeline, items: [WidgetHeadline], edition: WidgetEdition,
    fileManager: FileManager = .default
  ) {
    guard let url = fileURL(fileManager) else { return }
    let current = (try? Data(contentsOf: url)).flatMap(decode) ?? WidgetSnapshot()
    guard let data = encode(current.replacing(timeline, with: items, edition: edition)) else { return }
    try? data.write(to: url, options: .atomic)
  }
}

/// Titles the Today screen already shows. The widget does not call the network.
public enum WidgetHeadlines {
  public static func news(_ feed: Feed, lang: Lang) -> [WidgetHeadline] {
    let brief = TodayDigest.unique(TodayDigest.rows(feed, lang: lang))
    var items = brief.compactMap { row -> WidgetHeadline? in
      let item = row.itemId.flatMap { feed.itemsById[$0] }
      guard let title = line(item?.title(in: lang)) ?? line(row.text) else { return nil }
      let id = row.itemId.flatMap { $0.isEmpty ? nil : $0 } ?? "digest-\(row.rank)"
      return WidgetHeadline(
        id: id, title: title, preview: item.flatMap { blurb($0, lang: lang, title: title) },
        image: picture(itemId: item?.id, image: item?.imageUrl), source: item.flatMap { TodayFormat.host($0.url) })
    }
    if items.isEmpty {
      items = TodayStories.scope(feed, lang: lang).compactMap { story in
        guard let title = line(story.title) else { return nil }
        return WidgetHeadline(
          id: story.id, title: title, preview: blurb(story.item, lang: lang, title: title),
          image: picture(itemId: story.item.id, image: story.item.imageUrl),
          source: TodayFormat.host(story.item.url))
      }
    }
    return unique(items)
  }

  public static func papers(_ page: PapersPage, lang: Lang, now: Date = Date()) -> [WidgetHeadline] {
    let today = page.today(now)
    let ordered = (today.map { [$0] } ?? []) + (today.map { page.earlier(than: $0.date) } ?? page.papers)
    return unique(ordered.compactMap { paper in
      guard !paper.itemId.isEmpty, let title = line(paper.title(lang)) else { return nil }
      let opening = PaperOfDay.shortAbstract(paper.abstract, sentences: 1)
      return WidgetHeadline(
        id: paper.itemId, title: title, preview: opening == title ? nil : opening,
        image: paper.thumbnailURL?.absoluteString, source: TodayFormat.host(paper.paperUrl), date: paper.date)
    })
  }

  /// Family names, as the Models timeline draws them. That list stays English.
  public static func models(_ page: ModelReleasesPage) -> [WidgetHeadline] {
    unique(page.releases.compactMap { release in
      guard !release.id.isEmpty, let title = line(release.family) else { return nil }
      return WidgetHeadline(
        id: release.id, title: title, preview: aside(release.summary, title: title),
        image: release.shots.first?.imageURL.absoluteString ?? release.logoURL?.absoluteString,
        source: line(release.org), date: release.date, logo: release.logoURL?.absoluteString,
        kind: release.kind.label, score: score(release))
    })
  }

  /// The day's stories, counted as the Today header counts them.
  public static func newsEdition(_ feed: Feed, lang: Lang, checkedAt: Date?) -> WidgetEdition {
    let stories = TodayStories.scope(feed, lang: lang)
    return WidgetEdition(
      lang: lang, date: feed.days.first?.date ?? feed.tldr?.date, updatedAt: checkedAt ?? feed.updatedDate,
      count: stories.count)
  }

  /// The best Intelligence Index any model of the release has.
  private static func score(_ release: ModelRelease) -> Int? {
    release.models.flatMap(\.scores).filter { $0.benchmark == "aa_intelligence" }.map(\.value).max()
      .map { Int($0.rounded()) }
  }

  /// The very-short summary in this language, else the short one. Never the other language, and never a repeat of the title.
  private static func blurb(_ item: Item, lang: Lang, title: String) -> String? {
    let versions = SummaryVersions(item, lang: lang)
    return aside(versions.veryShort ?? versions.short, title: title)
  }

  private static func aside(_ raw: String?, title: String) -> String? {
    guard let text = line(raw), text != title else { return nil }
    return text
  }

  /// The same `/api/thumb` picture the Today rows use. A raw publisher URL is not stored.
  private static func picture(itemId: String?, image: String?) -> String? {
    guard let itemId else { return nil }
    return ThumbURL.url(itemId: itemId, image: image)?.absoluteString
  }

  private static func line(_ raw: String?) -> String? {
    guard let raw else { return nil }
    let text = raw.split { $0.isWhitespace }.joined(separator: " ")
    return text.isEmpty ? nil : text
  }

  private static func unique(_ items: [WidgetHeadline]) -> [WidgetHeadline] {
    var seen = Set<String>()
    return Array(items.filter { seen.insert($0.id).inserted }.prefix(WidgetSnapshot.limit))
  }
}

/// The headlines a widget shows, starting at `index` and wrapping. Count is at least one.
public enum WidgetWindow {
  public static func slice(_ items: [WidgetHeadline], index: Int, count: Int) -> [WidgetHeadline] {
    guard !items.isEmpty else { return [] }
    let start = ((index % items.count) + items.count) % items.count
    let shown = min(max(count, 1), items.count)
    return (0..<shown).map { items[(start + $0) % items.count] }
  }
}

/// The pictures one widget draws, and how large each has to be. The extension has a small memory
/// limit and a 1280 px picture is about 4 MB decoded, so only the lead story gets a large one.
public enum WidgetPicturePlan {
  /// The lead story's picture, a grid of `rows`, or the logos beside `rows` models.
  /// `all` is what the app saves ahead: every picture, large enough to lead.
  public enum Layout: Sendable { case lead, grid, logos, all }

  public struct Request: Equatable, Sendable {
    /// Names the saved file and the drawn picture.
    public let key: String
    public let url: String
    public let maxPixel: Int
  }

  public static let leadPixels = 1024
  public static let thumbPixels = 480
  public static let logoPixels = 120

  public static func logoKey(_ id: String) -> String { "logo-" + id }

  public static func requests(_ headlines: [WidgetHeadline], layout: Layout, rows: Int) -> [Request] {
    func pictures(_ count: Int, _ pixels: Int) -> [Request] {
      headlines.prefix(max(count, 0)).compactMap { item in
        item.image.map { Request(key: item.id, url: $0, maxPixel: pixels) }
      }
    }
    switch layout {
    case .lead: return pictures(1, leadPixels)
    case .grid: return pictures(rows, thumbPixels)
    case .all: return pictures(rows, leadPixels)
    case .logos:
      return headlines.prefix(max(rows, 0)).compactMap { item in
        item.logo.map { Request(key: logoKey(item.id), url: $0, maxPixel: logoPixels) }
      }
    }
  }
}

/// A small JPEG the app writes and the widget reads. The widget's own download is the backup.
public enum WidgetPictureFile {
  public static func fileName(for id: String) -> String {
    let cleaned = String(id.unicodeScalars.map { scalar in
      let ok = CharacterSet.alphanumerics.contains(scalar) || scalar == "-" || scalar == "_"
      return ok ? Character(scalar) : "-"
    })
    let name = cleaned.isEmpty ? "item" : String(cleaned.prefix(80))
    return name + ".jpg"
  }

  public static func write(_ id: String, jpeg: Data, fileManager: FileManager = .default) {
    guard let directory = directory(fileManager) else { return }
    try? fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
    try? jpeg.write(to: directory.appendingPathComponent(fileName(for: id)), options: .atomic)
  }

  public static func read(_ id: String, fileManager: FileManager = .default) -> Data? {
    guard let directory = directory(fileManager) else { return nil }
    return try? Data(contentsOf: directory.appendingPathComponent(fileName(for: id)))
  }

  private static func directory(_ fileManager: FileManager) -> URL? {
    WidgetSnapshotFile.fileURL(fileManager)?
      .deletingLastPathComponent()
      .appendingPathComponent("widget-pictures", isDirectory: true)
  }
}

/// Which story the widget is showing. Next moves it, and the list wraps.
public enum WidgetPageFile {
  public static let fileName = "widget-page.json"

  public static func index(_ timeline: TodayTimeline, fileManager: FileManager = .default) -> Int {
    guard let directory = container(fileManager) else { return 0 }
    return index(timeline, in: directory)
  }

  public static func index(_ timeline: TodayTimeline, in directory: URL) -> Int {
    pages(in: directory).value(timeline)
  }

  @discardableResult
  public static func advance(
    _ timeline: TodayTimeline, count: Int, fileManager: FileManager = .default
  ) -> Int {
    guard let directory = container(fileManager) else { return 0 }
    return advance(timeline, count: count, in: directory)
  }

  @discardableResult
  public static func advance(_ timeline: TodayTimeline, count: Int, in directory: URL) -> Int {
    var current = pages(in: directory)
    let next = count > 0 ? (current.value(timeline) + 1) % count : 0
    current.set(timeline, next)
    if let data = try? JSONEncoder().encode(current) {
      try? data.write(to: directory.appendingPathComponent(fileName), options: .atomic)
    }
    return next
  }

  private struct Pages: Codable {
    var news = 0
    var papers = 0
    var models = 0

    func value(_ timeline: TodayTimeline) -> Int {
      switch timeline {
      case .news: news
      case .papers: papers
      case .models: models
      }
    }

    mutating func set(_ timeline: TodayTimeline, _ index: Int) {
      switch timeline {
      case .news: news = index
      case .papers: papers = index
      case .models: models = index
      }
    }
  }

  private static func container(_ fileManager: FileManager) -> URL? {
    WidgetSnapshotFile.fileURL(fileManager)?.deletingLastPathComponent()
  }

  private static func pages(in directory: URL) -> Pages {
    let url = directory.appendingPathComponent(fileName)
    guard let data = try? Data(contentsOf: url), let pages = try? JSONDecoder().decode(Pages.self, from: data) else {
      return Pages()
    }
    return pages
  }
}

/// The links the widget opens. The app has no other custom scheme.
/// `aidr://today?timeline=news|papers|models`, `aidr://story?id=…` and `aidr://paper?date=…`.
public enum WidgetLink {
  public static func url(_ timeline: TodayTimeline) -> URL? {
    url("today", "timeline", timeline.rawValue)
  }

  /// The story itself, or the paper of that day. A row with nothing to open goes to its timeline.
  public static func url(_ timeline: TodayTimeline, headline: WidgetHeadline?) -> URL? {
    let own: URL? = switch timeline {
    case .news: headline.flatMap { url("story", "id", $0.id) }
    case .papers: headline?.date.flatMap { url("paper", "date", $0) }
    case .models: nil
    }
    guard let own, SiteLink(own) != nil else { return url(timeline) }
    return own
  }

  private static func url(_ host: String, _ name: String, _ value: String) -> URL? {
    var components = URLComponents()
    components.scheme = "aidr"
    components.host = host
    components.queryItems = [URLQueryItem(name: name, value: value)]
    return components.url
  }
}
