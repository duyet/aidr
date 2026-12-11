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
}

/// GET /api/papers?limit=N: the newest picks first. Language-neutral: each
/// paper carries both explainers.
public struct PapersPage: Decodable, Sendable, Equatable {
  public var papers: [PaperOfDay]

  enum CodingKeys: String, CodingKey { case papers }

  public init(papers: [PaperOfDay]) {
    self.papers = papers
  }

  public init(from decoder: Decoder) throws {
    papers = try decoder.container(keyedBy: CodingKeys.self).decodeLossy(PaperOfDay.self, forKey: .papers)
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
    // A malformed explainer reads as one that is not written yet, not a lost paper.
    explainerEn = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerEn)
    explainerVi = try? c.decodeIfPresent(PaperExplainer.self, forKey: .explainerVi)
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
