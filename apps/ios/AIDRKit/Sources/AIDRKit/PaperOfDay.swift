import Foundation

public struct PaperExplainer: Decodable, Sendable, Equatable {
  public var tldr: String
  public var problem: String
  public var idea: String
  public var steps: [String]
  public var result: String
  public var limits: String
  public var figure: PaperFigure?
}

extension PaperExplainer {
  enum CodingKeys: String, CodingKey { case tldr, problem, idea, steps, result, limits, figure }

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

  public static func next(of id: String, stages: [[PaperFigureNode]], edges: [PaperFigureEdge]) -> [String] {
    let labels = Dictionary(stages.flatMap { $0 }.map { ($0.id, $0.label) }, uniquingKeysWith: { first, _ in first })
    return edges.filter { $0.from == id }.map { labels[$0.to] ?? $0.to }
  }
}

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

  public static let limit = 30

  public func paper(on date: String) -> PaperOfDay? {
    papers.first { $0.date == date }
  }

  public func today(_ now: Date = Date()) -> PaperOfDay? {
    paper(on: ArchiveCalendar.today(now))
  }

  public func earlier(than date: String) -> [PaperOfDay] {
    papers.filter { $0.date != date }
  }
}

public struct PaperOfDay: Decodable, Sendable, Equatable, Identifiable {
  public var date: String
  public var itemId: String
  public var paperId: String?
  public var title: String
  public var titleVi: String?
  public var authors: [String]
  public var paperUrl: String
  /// The paper's picture: a path on the server's proxy. Nil when it has none
  /// and from an older server; the screens draw a tile then.
  public var thumbnailUrl: String?
  /// The paper's own abstract. Nil from a server that does not send it.
  /// A stub shorter than a sentence is not shown; the explainer never stands in.
  public var abstract: String?
  public var explainerEn: PaperExplainer?
  public var explainerVi: PaperExplainer?
  /// The picture of the main result. Nil until one is written, and from an older server.
  public var findings: PaperFindings?
  /// Published AI;DR stories that link or name the paper; empty on older servers.
  public var relatedNews: [PaperStory]
  /// Model releases whose Hugging Face tags cite the paper.
  public var models: [PaperModel]

  public var id: String { date }

  enum CodingKeys: String, CodingKey {
    case date, itemId, paperId, title, titleVi, authors, paperUrl, thumbnailUrl, abstract
    case explainerEn, explainerVi, findings, relatedNews, models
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
    thumbnailUrl = try? c.decodeIfPresent(String.self, forKey: .thumbnailUrl)
    abstract = try? c.decodeIfPresent(String.self, forKey: .abstract)
    explainerEn = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerEn)
    explainerVi = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerVi)
    findings = try? c.decodeIfPresent(PaperFindings.self, forKey: .findings)
    relatedNews = (try? c.decodeLossy(PaperStory.self, forKey: .relatedNews)) ?? []
    models = (try? c.decodeLossy(PaperModel.self, forKey: .models)) ?? []
  }

  public func explainer(_ lang: Lang) -> PaperExplainer? {
    lang == .vi ? explainerVi : explainerEn
  }

  public func finding(_ lang: Lang) -> PaperFinding? {
    lang == .vi ? findings?.vi : findings?.en
  }

  /// The stored abstract when it is at least one sentence (three words and a stop).
  public var readableAbstract: String? { Self.readableAbstract(abstract) }

  /// The first two sentences, for the paper page. A one-sentence abstract is kept whole.
  public var shortAbstract: String? { Self.shortAbstract(abstract) }

  /// What the paper page shows under the title: the one-sentence explainer in
  /// this language. The abstract is English, so its opening stands in for English only.
  public func summary(_ lang: Lang) -> String? {
    let line = explainer(lang)?.tldr.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if !line.isEmpty { return line }
    return lang == .en ? shortAbstract : nil
  }

  /// What Read more opens the summary into. English has the whole abstract when it
  /// says more. Vietnamese has only its own summary, never the English abstract.
  public func fullSummary(_ lang: Lang) -> String? {
    guard let short = summary(lang) else { return nil }
    guard lang == .en, let readableAbstract, readableAbstract.count > short.count + 40 else { return short }
    return readableAbstract
  }

  /// First lines for the document preview: the abstract, else the one-sentence explainer.
  public func previewExcerpt(_ lang: Lang) -> String? {
    if let readableAbstract { return readableAbstract }
    let line = explainer(lang)?.tldr.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return line.isEmpty ? nil : line
  }

  public static func readableAbstract(_ raw: String?) -> String? {
    guard let raw else { return nil }
    let text = raw.split { $0.isWhitespace }.joined(separator: " ")
    let words = text.split { $0.isWhitespace }
    guard words.count >= 3, text.contains(where: { ".!?…".contains($0) }) else { return nil }
    return text
  }

  /// The opening of an abstract: two sentences, or one when that is all there is.
  /// A stop counts only before a space or the end, so "2.4" stays whole.
  /// A sentence that runs past 320 characters is cut on a word.
  public static func shortAbstract(_ raw: String?, sentences: Int = 2) -> String? {
    guard let text = readableAbstract(raw) else { return nil }
    var stops = 0
    var end = text.endIndex
    var index = text.startIndex
    while index < text.endIndex {
      let next = text.index(after: index)
      if ".!?…".contains(text[index]), next == text.endIndex || text[next].isWhitespace {
        stops += 1
        if stops == sentences {
          end = next
          break
        }
      }
      index = next
    }
    var clip = String(text[..<end]).trimmingCharacters(in: .whitespacesAndNewlines)
    guard clip.count > 320 else { return clip.isEmpty ? nil : clip }
    let cut = clip.prefix(320)
    if let space = cut.lastIndex(of: " "), cut.distance(from: cut.startIndex, to: space) > 80 {
      clip = String(cut[..<space])
    } else {
      clip = String(cut)
    }
    return clip + "…"
  }

  public func title(_ lang: Lang) -> String {
    lang == .vi ? titleVi ?? title : title
  }

  public func originalTitle(_ lang: Lang) -> String? {
    lang == .vi && titleVi != nil ? title : nil
  }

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

  public func shortDate(_ lang: Lang) -> String {
    guard let value = EditionDate.parse(date) else { return date }
    let formatter = DateFormatter()
    formatter.locale = lang.locale
    formatter.timeZone = .gmt
    formatter.dateFormat = lang == .vi ? "d MMM" : "MMM d"
    return formatter.string(from: value)
  }

  public var paperURL: URL? { Self.webURL(paperUrl) }

  public var thumbnailURL: URL? { PaperThumbnail.url(thumbnailUrl) }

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
  /// The story's own picture (`image_url`). Nil from an older server or a story with none: the row keeps its text layout.
  public var imageUrl: String?

  /// The row's thumbnail, through the same `/api/thumb` proxy the Today rows use. Nil with no picture.
  public func thumbURL(base: URL = APIClient.production) -> URL? {
    ThumbURL.url(base: base, itemId: id, image: imageUrl)
  }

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
  /// The paper's picture: a path on the server's proxy, or nil.
  public var thumbnailUrl: String?
  public var relatedNews: [PaperStory]
  public var models: [PaperModel]

  public var id: String { paperId }

  enum CodingKeys: String, CodingKey {
    case paperId, title, authors, listedOn, upvotes, sources, paperUrl, thumbnailUrl, relatedNews, models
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
    thumbnailUrl = try? c.decodeIfPresent(String.self, forKey: .thumbnailUrl)
    relatedNews = (try? c.decodeLossy(PaperStory.self, forKey: .relatedNews)) ?? []
    models = (try? c.decodeLossy(PaperModel.self, forKey: .models)) ?? []
  }

  public var paperURL: URL? { PaperOfDay.webURL(paperUrl) }

  public var thumbnailURL: URL? { PaperThumbnail.url(thumbnailUrl) }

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
