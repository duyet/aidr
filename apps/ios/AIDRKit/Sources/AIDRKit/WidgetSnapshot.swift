import Foundation

/// One headline the home-screen widget can draw. Titles are already in the reader's language.
/// The timeline is which list this row belongs to, not a third field on the row.
public struct WidgetHeadline: Codable, Equatable, Sendable, Identifiable {
  public var id: String
  public var title: String

  public init(id: String, title: String) {
    self.id = id
    self.title = title
  }
}

/// The three Today timelines, capped so the widget file stays a list of titles.
public struct WidgetSnapshot: Codable, Equatable, Sendable {
  public static let limit = 6

  public var news: [WidgetHeadline]
  public var papers: [WidgetHeadline]
  public var models: [WidgetHeadline]

  public init(
    news: [WidgetHeadline] = [], papers: [WidgetHeadline] = [], models: [WidgetHeadline] = []
  ) {
    self.news = news
    self.papers = papers
    self.models = models
  }

  public func headlines(_ timeline: TodayTimeline) -> [WidgetHeadline] {
    switch timeline {
    case .news: news
    case .papers: papers
    case .models: models
    }
  }

  /// Keeps the other timelines. A loaded empty list replaces a stale one.
  public func replacing(_ timeline: TodayTimeline, with items: [WidgetHeadline]) -> WidgetSnapshot {
    var copy = self
    let clipped = Array(items.prefix(Self.limit))
    switch timeline {
    case .news: copy.news = clipped
    case .papers: copy.papers = clipped
    case .models: copy.models = clipped
    }
    return copy
  }

  enum CodingKeys: String, CodingKey { case news, papers, models }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    news = try c.decodeIfPresent([WidgetHeadline].self, forKey: .news) ?? []
    papers = try c.decodeIfPresent([WidgetHeadline].self, forKey: .papers) ?? []
    models = try c.decodeIfPresent([WidgetHeadline].self, forKey: .models) ?? []
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(news, forKey: .news)
    try c.encode(papers, forKey: .papers)
    try c.encode(models, forKey: .models)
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
    _ timeline: TodayTimeline, items: [WidgetHeadline], fileManager: FileManager = .default
  ) {
    guard let url = fileURL(fileManager) else { return }
    let current = (try? Data(contentsOf: url)).flatMap(decode) ?? WidgetSnapshot()
    guard let data = encode(current.replacing(timeline, with: items)) else { return }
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
      return WidgetHeadline(id: id, title: title)
    }
    if items.isEmpty {
      items = TodayStories.scope(feed, lang: lang).compactMap { story in
        guard let title = line(story.title) else { return nil }
        return WidgetHeadline(id: story.id, title: title)
      }
    }
    return unique(items)
  }

  public static func papers(_ page: PapersPage, lang: Lang, now: Date = Date()) -> [WidgetHeadline] {
    let today = page.today(now)
    let ordered = (today.map { [$0] } ?? []) + (today.map { page.earlier(than: $0.date) } ?? page.papers)
    return unique(ordered.compactMap { paper in
      guard !paper.itemId.isEmpty, let title = line(paper.title(lang)) else { return nil }
      return WidgetHeadline(id: paper.itemId, title: title)
    })
  }

  /// Family names, as the Models timeline draws them. That list stays English.
  public static func models(_ page: ModelReleasesPage) -> [WidgetHeadline] {
    unique(page.releases.compactMap { release in
      guard !release.id.isEmpty, let title = line(release.family) else { return nil }
      return WidgetHeadline(id: release.id, title: title)
    })
  }

  private static func line(_ raw: String?) -> String? {
    guard let raw else { return nil }
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    return text.isEmpty ? nil : text
  }

  private static func unique(_ items: [WidgetHeadline]) -> [WidgetHeadline] {
    var seen = Set<String>()
    return Array(items.filter { seen.insert($0.id).inserted }.prefix(WidgetSnapshot.limit))
  }
}

/// `aidr://today?timeline=news|papers|models`. The app has no other custom scheme.
public enum WidgetLink {
  public static func url(_ timeline: TodayTimeline) -> URL? {
    var components = URLComponents()
    components.scheme = "aidr"
    components.host = "today"
    components.queryItems = [URLQueryItem(name: "timeline", value: timeline.rawValue)]
    return components.url
  }
}
