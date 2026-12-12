import Foundation

/// One explanation of a paper in one language, in the fixed shape the diagram
/// draws: the problem, the key idea, the steps of how it works, the result,
/// then its limits.
public struct PaperExplainer: Decodable, Sendable, Equatable {
  /// One sentence a reader can stop at.
  public var tldr: String
  public var problem: String
  public var idea: String
  /// How it works, in order: 2 to 4.
  public var steps: [String]
  public var result: String
  public var limits: String
  /// The generated diagram (apps/web/src/lib/paper-figure.ts); nil on older rows.
  public var figure: PaperFigure?
}

extension PaperExplainer {
  enum CodingKeys: String, CodingKey { case tldr, problem, idea, steps, result, limits, figure }

  /// A figure that does not decode, or a kind this build does not know, is
  /// dropped; the explainer it came with stays.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    tldr = try c.decode(String.self, forKey: .tldr)
    problem = try c.decode(String.self, forKey: .problem)
    idea = try c.decode(String.self, forKey: .idea)
    steps = try c.decode([String].self, forKey: .steps)
    result = try c.decode(String.self, forKey: .result)
    limits = try c.decode(String.self, forKey: .limits)
    figure = try? c.decodeIfPresent(PaperFigure.self, forKey: .figure)
  }
}

public struct PaperFigureNode: Decodable, Sendable, Equatable {
  public var id: String
  public var label: String
  public var detail: String?
}

public struct PaperFigureEdge: Decodable, Sendable, Equatable {
  public var from: String
  public var to: String
}

public struct PaperFigureRow: Decodable, Sendable, Equatable {
  public var aspect: String
  public var baseline: String
  public var method: String
}

/// One paper's diagram as typed data. `flow`: stages of boxes, every edge
/// from one stage to the next. `compare`: the method against a baseline.
public enum PaperFigure: Decodable, Sendable, Equatable {
  case flow(caption: String, stages: [[PaperFigureNode]], edges: [PaperFigureEdge])
  case compare(caption: String, baseline: String, method: String, rows: [PaperFigureRow])

  enum CodingKeys: String, CodingKey { case kind, caption, stages, edges, baseline, method, rows }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    let caption = try c.decode(String.self, forKey: .caption)
    switch try c.decode(String.self, forKey: .kind) {
    case "flow":
      self = .flow(
        caption: caption,
        stages: try c.decode([[PaperFigureNode]].self, forKey: .stages),
        edges: try c.decode([PaperFigureEdge].self, forKey: .edges))
    case "compare":
      self = .compare(
        caption: caption,
        baseline: try c.decode(String.self, forKey: .baseline),
        method: try c.decode(String.self, forKey: .method),
        rows: try c.decode([PaperFigureRow].self, forKey: .rows))
    default:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "unknown figure kind")
    }
  }

  public var caption: String {
    switch self {
    case let .flow(caption, _, _), let .compare(caption, _, _, _): caption
    }
  }

  /// The labels a box's arrows lead to, in edge order.
  public static func next(of id: String, stages: [[PaperFigureNode]], edges: [PaperFigureEdge]) -> [String] {
    let labels = Dictionary(stages.flatMap { $0 }.map { ($0.id, $0.label) }, uniquingKeysWith: { first, _ in first })
    return edges.filter { $0.from == id }.map { labels[$0.to] ?? $0.to }
  }
}

/// GET /api/papers?limit=N: the newest picks first. Language-neutral: each
/// paper carries both explainers.
public struct PapersPage: Decodable, Sendable, Equatable {
  public var papers: [PaperOfDay]
  /// The paper catalog: trending and recent Hugging Face Daily Papers. Nil
  /// from a server that has none, or when it does not decode.
  public var catalog: PaperCatalog?

  enum CodingKeys: String, CodingKey { case papers, catalog }

  public init(papers: [PaperOfDay], catalog: PaperCatalog? = nil) {
    self.papers = papers
    self.catalog = catalog
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    papers = try c.decodeLossy(PaperOfDay.self, forKey: .papers)
    catalog = try? c.decodeIfPresent(PaperCatalog.self, forKey: .catalog)
  }

  /// How many picks the app asks for: the paper screen's archive.
  public static let limit = 30

  public func paper(on date: String) -> PaperOfDay? {
    papers.first { $0.date == date }
  }

  /// The pick published on the audience-zone day of `now`. Nil before the
  /// day's pick (07:30 there) and on the days with none.
  public func today(_ now: Date = Date()) -> PaperOfDay? {
    paper(on: ArchiveCalendar.today(now))
  }

  /// Every pick but `date`, newest first.
  public func earlier(than date: String) -> [PaperOfDay] {
    papers.filter { $0.date != date }
  }
}

/// The paper of one day (docs/decisions/paper-of-the-day.md).
public struct PaperOfDay: Decodable, Sendable, Equatable, Identifiable {
  /// "2026-12-11", the audience-zone day it is published.
  public var date: String
  /// The story about the paper.
  public var itemId: String
  public var paperId: String?
  /// As the paper states it, in English.
  public var title: String
  /// The story's Vietnamese title, when it was translated.
  public var titleVi: String?
  /// Up to 8 names; may be empty.
  public var authors: [String]
  public var paperUrl: String
  public var explainerEn: PaperExplainer?
  public var explainerVi: PaperExplainer?
  /// Published AI;DR stories that link or name the paper; empty on older servers.
  public var relatedNews: [PaperStory]
  /// Model releases whose Hugging Face tags cite the paper.
  public var models: [PaperModel]

  public var id: String { date }

  enum CodingKeys: String, CodingKey {
    case date, itemId, paperId, title, titleVi, authors, paperUrl, explainerEn, explainerVi, relatedNews, models
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    date = try c.decode(String.self, forKey: .date)
    itemId = try c.decode(String.self, forKey: .itemId)
    paperId = try c.decodeIfPresent(String.self, forKey: .paperId)
    title = try c.decode(String.self, forKey: .title)
    titleVi = try c.decodeIfPresent(String.self, forKey: .titleVi).flatMap { $0.isEmpty ? nil : $0 }
    authors = (try? c.decodeIfPresent([String].self, forKey: .authors)) ?? []
    paperUrl = try c.decode(String.self, forKey: .paperUrl)
    // A malformed explainer reads as one that is not written yet, not a lost paper.
    explainerEn = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerEn)
    explainerVi = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerVi)
    relatedNews = (try? c.decodeLossy(PaperStory.self, forKey: .relatedNews)) ?? []
    models = (try? c.decodeLossy(PaperModel.self, forKey: .models)) ?? []
  }

  /// The explainer in `lang` only. Nil means not written yet in that
  /// language: the screen says so and never shows the other one.
  public func explainer(_ lang: Lang) -> PaperExplainer? {
    lang == .vi ? explainerVi : explainerEn
  }

  /// The Vietnamese story title for a VI reader when there is one, else the
  /// paper's own title, the name it is known by (as the web shows it).
  public func title(_ lang: Lang) -> String {
    lang == .vi ? titleVi ?? title : title
  }

  /// The paper's own title under a translated one; nil when the heading is it already.
  public func originalTitle(_ lang: Lang) -> String? {
    lang == .vi && titleVi != nil ? title : nil
  }

  /// "Ann Lee, Bo Chen, Cy Diaz and 5 more", or nil with no authors.
  public func authorLine(_ lang: Lang, shown: Int = 3) -> String? {
    Self.authorLine(authors, lang, shown: shown)
  }

  static func authorLine(_ authors: [String], _ lang: Lang, shown: Int = 3) -> String? {
    guard !authors.isEmpty else { return nil }
    let names = authors.prefix(shown).joined(separator: ", ")
    let more = authors.count - min(shown, authors.count)
    guard more > 0 else { return names }
    return lang == .vi ? "\(names) và \(more) người khác" : "\(names) and \(more) more"
  }

  /// "Dec 10" / "10 thg 12", for the archive rows.
  public func shortDate(_ lang: Lang) -> String {
    guard let value = EditionDate.parse(date) else { return date }
    let formatter = DateFormatter()
    formatter.locale = lang.locale
    formatter.timeZone = .gmt
    formatter.dateFormat = lang == .vi ? "d MMM" : "MMM d"
    return formatter.string(from: value)
  }

  /// The paper page, for a link out. Nil unless it is http(s).
  public var paperURL: URL? { Self.webURL(paperUrl) }

  /// The paper's page on aidr.today, for Share.
  public func shareURL(_ lang: Lang) -> URL? {
    URL(string: "https://aidr.today/papers/\(date)?lang=\(lang.rawValue)")
  }

  static func webURL(_ raw: String?) -> URL? {
    guard let raw, let url = URL(string: raw), let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
      url.host() != nil
    else { return nil }
    return url
  }
}

/// A published AI;DR story that links or names a paper.
public struct PaperStory: Decodable, Sendable, Hashable, Identifiable {
  /// The story id; its screen is Route.story(id:).
  public var id: String
  public var title: String
  public var titleVi: String?
  /// Epoch seconds.
  public var publishedAt: Int

  /// The story's title in `lang`, or nil when it has none there: the
  /// English and Vietnamese lists never borrow each other's titles.
  public func title(_ lang: Lang) -> String? {
    lang == .vi ? titleVi.flatMap { $0.isEmpty ? nil : $0 } : title
  }
}

/// A model release whose Hugging Face tags cite a paper.
public struct PaperModel: Decodable, Sendable, Hashable, Identifiable {
  /// hf:<org>/<repo>
  public var key: String
  public var name: String
  public var org: String
  public var url: String

  public var id: String { key }
  /// The model page, for a link out. Nil unless it is http(s).
  public var webURL: URL? { PaperOfDay.webURL(url) }
}

/// One paper of the catalog: listed by Hugging Face Daily Papers, its
/// trending list or arXiv, with no explainer.
public struct PaperListing: Decodable, Sendable, Hashable, Identifiable {
  public var paperId: String
  public var title: String
  public var authors: [String]
  /// YYYY-MM-DD: the Daily Papers date.
  public var listedOn: String
  public var upvotes: Int
  /// "hf-daily", "hf-trending", "arxiv".
  public var sources: [String]
  public var paperUrl: String
  public var relatedNews: [PaperStory]
  public var models: [PaperModel]

  public var id: String { paperId }

  enum CodingKeys: String, CodingKey {
    case paperId, title, authors, listedOn, upvotes, sources, paperUrl, relatedNews, models
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    paperId = try c.decode(String.self, forKey: .paperId)
    title = try c.decode(String.self, forKey: .title)
    authors = (try? c.decodeIfPresent([String].self, forKey: .authors)) ?? []
    listedOn = try c.decode(String.self, forKey: .listedOn)
    upvotes = (try? c.decodeIfPresent(Int.self, forKey: .upvotes)) ?? 0
    sources = (try? c.decodeIfPresent([String].self, forKey: .sources)) ?? []
    paperUrl = try c.decode(String.self, forKey: .paperUrl)
    relatedNews = (try? c.decodeLossy(PaperStory.self, forKey: .relatedNews)) ?? []
    models = (try? c.decodeLossy(PaperModel.self, forKey: .models)) ?? []
  }

  public var paperURL: URL? { PaperOfDay.webURL(paperUrl) }

  public func authorLine(_ lang: Lang, shown: Int = 3) -> String? {
    PaperOfDay.authorLine(authors, lang, shown: shown)
  }

  /// "Dec 10" / "10 thg 12".
  public func shortDate(_ lang: Lang) -> String {
    guard let value = EditionDate.parse(listedOn) else { return listedOn }
    let formatter = DateFormatter()
    formatter.locale = lang.locale
    formatter.timeZone = .gmt
    formatter.dateFormat = lang == .vi ? "d MMM" : "MMM d"
    return formatter.string(from: value)
  }
}

/// The paper catalog in /api/papers.
public struct PaperCatalog: Decodable, Sendable, Equatable {
  /// On the Hugging Face trending list now, most upvoted first.
  public var trending: [PaperListing]
  /// Daily Papers of the last days, newest day first.
  public var recent: [PaperListing]

  enum CodingKeys: String, CodingKey { case trending, recent }

  public init(trending: [PaperListing], recent: [PaperListing]) {
    self.trending = trending
    self.recent = recent
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    trending = try c.decodeLossy(PaperListing.self, forKey: .trending)
    recent = try c.decodeLossy(PaperListing.self, forKey: .recent)
  }

  /// Recent papers not already in the trending list.
  public var moreRecent: [PaperListing] {
    let shown = Set(trending.map(\.paperId))
    return recent.filter { !shown.contains($0.paperId) }
  }
}
