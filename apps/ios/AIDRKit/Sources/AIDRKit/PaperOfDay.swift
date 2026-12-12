import Foundation

public struct PaperExplainer: Decodable, Sendable, Equatable {
  public var tldr: String
  public var problem: String
  public var idea: String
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

public struct PapersPage: Decodable, Sendable, Equatable {
  public var papers: [PaperOfDay]

  enum CodingKeys: String, CodingKey { case papers }

  public init(papers: [PaperOfDay]) {
    self.papers = papers
  }

  public init(from decoder: Decoder) throws {
    papers = try decoder.container(keyedBy: CodingKeys.self).decodeLossy(PaperOfDay.self, forKey: .papers)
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
  public var explainerEn: PaperExplainer?
  public var explainerVi: PaperExplainer?

  public var id: String { date }

  enum CodingKeys: String, CodingKey {
    case date, itemId, paperId, title, titleVi, authors, paperUrl, explainerEn, explainerVi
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
    explainerEn = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerEn)
    explainerVi = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerVi)
  }

  public func explainer(_ lang: Lang) -> PaperExplainer? {
    lang == .vi ? explainerVi : explainerEn
  }

  public func title(_ lang: Lang) -> String {
    lang == .vi ? titleVi ?? title : title
  }

  public func originalTitle(_ lang: Lang) -> String? {
    lang == .vi && titleVi != nil ? title : nil
  }

  public func authorLine(_ lang: Lang, shown: Int = 3) -> String? {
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
