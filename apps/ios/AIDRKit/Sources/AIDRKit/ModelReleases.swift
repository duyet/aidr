import Foundation

/// Who the history comes from, as the server credits it.
public struct ModelCredit: Decodable, Sendable, Equatable {
  public var name: String
  public var url: String
  public var license: String

  public var link: URL? { PaperOfDay.webURL(url) }

  public func line(_ lang: Lang) -> String {
    lang == .vi ? "Lịch sử từ \(name) · \(license)" : "History from \(name) · \(license)"
  }
}

public struct ModelReleasesPage: Decodable, Sendable, Equatable {
  public static let pageLimit = 50

  public var days: Int?
  /// The cursor to pass as `before` for the next, older page. Nil when there is no more history.
  public var nextBefore: String?
  public var credit: ModelCredit?
  public var releases: [ModelRelease]
  /// What the filter sheet offers. Only the first page carries it, and an older server none.
  public var facets: ModelFacets?
  /// What each score's benchmark id means. Empty from a server that does not send it.
  public var benchmarkDefs: [BenchmarkDef]

  enum CodingKeys: String, CodingKey { case days, nextBefore, credit, releases, facets, benchmarkDefs }

  public init(
    days: Int? = nil, nextBefore: String? = nil, credit: ModelCredit? = nil, releases: [ModelRelease],
    facets: ModelFacets? = nil, benchmarkDefs: [BenchmarkDef] = []
  ) {
    self.days = days
    self.nextBefore = nextBefore
    self.credit = credit
    self.releases = releases
    self.facets = facets
    self.benchmarkDefs = benchmarkDefs
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    days = try? c.decodeIfPresent(Int.self, forKey: .days)
    nextBefore = (try? c.decodeIfPresent(String.self, forKey: .nextBefore)).flatMap { $0.isEmpty ? nil : $0 }
    credit = try? c.decodeIfPresent(ModelCredit.self, forKey: .credit)
    releases = try c.decodeLossy(ModelRelease.self, forKey: .releases)
    facets = try? c.decodeIfPresent(ModelFacets.self, forKey: .facets)
    benchmarkDefs = (try? c.decodeLossy(BenchmarkDef.self, forKey: .benchmarkDefs)) ?? []
  }

  /// This page followed by an older one: a release already listed is not listed twice, and the cursor moves on.
  public func appending(_ older: ModelReleasesPage) -> ModelReleasesPage {
    var seen = Set(releases.map(\.id))
    var merged = self
    merged.releases += older.releases.filter { seen.insert($0.id).inserted }
    merged.nextBefore = older.nextBefore
    return merged
  }

  /// Month sections, newest first, each holding its days.
  public var byMonth: [ModelReleaseMonth] {
    var out: [ModelReleaseMonth] = []
    for day in byDay {
      let month = String(day.date.prefix(7))
      if out.last?.id == month {
        out[out.count - 1].days.append(day)
      } else {
        out.append(ModelReleaseMonth(id: month, days: [day]))
      }
    }
    return out
  }

  /// "Back to December 2026", from the oldest release loaded. Nil with nothing loaded.
  public func historySubtitle(_ lang: Lang) -> String? {
    guard let oldest = releases.map(\.date).min(), let month = ModelReleaseMonth.title(oldest, lang) else { return nil }
    return lang == .vi ? "Từ \(month.lowercased()) đến nay" : "Back to \(month)"
  }

  public var byDay: [ModelReleaseDay] {
    var out: [ModelReleaseDay] = []
    for release in releases {
      if out.last?.date == release.date {
        out[out.count - 1].releases.append(release)
      } else {
        out.append(ModelReleaseDay(date: release.date, releases: [release]))
      }
    }
    return out
  }

  public func release(id: String) -> ModelRelease? { releases.first { $0.id == id } }

  /// The release whose related stories include this one, so a story can open that model page.
  public func releaseID(story id: String) -> String? {
    releases.first { $0.storyIDs.contains(id) }?.id
  }

  /// The release a headline names, when the story was not joined onto it. A name counts only when it has a letter and a digit, so "Google" does not match every Google story.
  public func releaseID(naming titles: [String]) -> String? {
    let haystacks = titles.map(Self.words).filter { !$0.isEmpty }
    guard !haystacks.isEmpty else { return nil }
    return releases.first { release in
      ([release.family] + release.models.map(\.name)).contains { name in
        let phrase = Self.words(name)
        guard phrase.contains(where: \.isLetter), phrase.contains(where: \.isNumber) else { return false }
        return haystacks.contains { Self.contains($0, phrase: phrase) }
      }
    }?.id
  }

  /// `Gemini Decision 2` and `gemini-decision-2` both read ` gemini decision 2 `.
  static func words(_ text: String) -> String {
    var out = ""
    var previous: Character?
    for character in text.lowercased() {
      let token = character.isLetter || character.isNumber
      if token {
        if let previous, (previous.isLetter || previous.isNumber), previous.isLetter != character.isLetter {
          out.append(" ")
        }
        out.append(character)
      } else if !out.isEmpty, !out.hasSuffix(" ") {
        out.append(" ")
      }
      previous = character
    }
    let trimmed = out.trimmingCharacters(in: .whitespaces)
    return trimmed.isEmpty ? "" : " \(trimmed) "
  }

  /// The phrase is a whole name: `gemini decision 2` is not inside `gemini decision 20` or `gemini decision 2 5`.
  static func contains(_ haystack: String, phrase: String) -> Bool {
    guard let range = haystack.range(of: phrase) else { return false }
    return haystack[range.upperBound...].first?.isNumber != true
  }

  public func models(except key: String) -> [ListedModel] {
    releases.flatMap { release in
      release.models.filter { $0.key != key }.map { ListedModel(model: $0, org: release.org, logoURL: release.logoURL) }
    }
  }
}

public struct ListedModel: Sendable, Equatable, Identifiable {
  public var model: ReleasedModel
  public var org: String
  public var id: String { model.key }

  public var logoURL: URL?

  public init(model: ReleasedModel, org: String, logoURL: URL? = nil) {
    self.model = model
    self.org = org
    self.logoURL = logoURL
  }
}

public struct ModelReleaseDay: Sendable, Equatable, Identifiable {
  public var date: String
  public var releases: [ModelRelease]
  public var id: String { date }
}

public struct ModelReleaseMonth: Sendable, Equatable, Identifiable {
  /// "2026-12".
  public var id: String
  public var days: [ModelReleaseDay]

  public func title(_ lang: Lang) -> String { Self.title(id, lang) ?? id }

  /// "December 2026" or "Tháng 12, 2026" from a date or a month. Nil when it is neither.
  static func title(_ date: String, _ lang: Lang) -> String? {
    let parts = date.split(separator: "-")
    guard parts.count >= 2, let year = Int(parts[0]), let month = Int(parts[1]), (1...12).contains(month) else { return nil }
    return lang == .vi ? "Tháng \(month), \(year)" : "\(englishMonths[month - 1]) \(year)"
  }

  private static let englishMonths = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ]
}

public enum ModelKind: String, Decodable, Sendable, Equatable {
  case openWeight = "open-weight"
  case api

  /// English in both languages: model terms stay untranslated on the Models timeline (owner, 2026-12-13).
  public var label: String {
    switch self {
    case .openWeight: "Open Weight"
    case .api: "API"
    }
  }
}

/// The modality the server read from `task`. Not Open Weight vs API. A value outside this set is not a kind.
public enum ModelTaskKind: String, Decodable, Sendable, Equatable {
  case llm, decision, tts, stt, audio, image, video

  /// English in both languages: model terms stay untranslated on the Models timeline.
  public var label: String {
    switch self {
    case .llm: "LLM"
    case .decision: "Decision"
    case .tts: "TTS"
    case .stt: "STT"
    case .audio: "Audio"
    case .image: "Image"
    case .video: "Video"
    }
  }
}

public struct ModelRelease: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var family: String
  public var org: String
  /// The organization's mark as the server sends it (https, square). Nil when it has none: the row draws a monogram.
  public var logo: String?
  public var date: String
  public var kind: ModelKind
  /// Modality from the stored task. Nil when the server does not name one, including an empty task.
  public var taskKind: ModelTaskKind?
  /// An original release by the lab that trained it, not a fine-tune or repackage. True when the server does not say.
  public var upstream: Bool
  /// The lab's top model line. False when the server does not say.
  public var flagship: Bool
  /// The lab's chart colour. Nil from a server that does not send it: the rail keeps its neutral dot.
  public var accentLight: String?
  public var accentDark: String?
  public var models: [ReleasedModel]
  public var stories: [ModelReleaseStory]

  enum CodingKeys: String, CodingKey {
    case id, family, org, logo, date, kind, taskKind, upstream, flagship, accentLight, accentDark, models, stories
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    family = try c.decode(String.self, forKey: .family)
    org = try c.decode(String.self, forKey: .org)
    logo = try? c.decodeIfPresent(String.self, forKey: .logo)
    date = try c.decode(String.self, forKey: .date)
    kind = try c.decode(ModelKind.self, forKey: .kind)
    taskKind = nil
    if c.contains(.taskKind), let raw = try? c.decode(String.self, forKey: .taskKind) {
      taskKind = ModelTaskKind(rawValue: raw)
    }
    upstream = (try? c.decodeIfPresent(Bool.self, forKey: .upstream)) ?? true
    flagship = (try? c.decodeIfPresent(Bool.self, forKey: .flagship)) ?? false
    accentLight = try? c.decodeIfPresent(String.self, forKey: .accentLight)
    accentDark = try? c.decodeIfPresent(String.self, forKey: .accentDark)
    models = try c.decodeLossy(ReleasedModel.self, forKey: .models)
    stories = try c.decodeLossy(ModelReleaseStory.self, forKey: .stories)
  }

  public var story: ModelReleaseStory? { stories.first }

  public var logoURL: URL? { ProviderLogo.url(logo) }

  /// The stories about the release, in the server's order: a sideways swipe on one moves along these.
  public var storyIDs: [String] { stories.map(\.id) }

  /// "fernlab" or "fernlab · 2 models": the line under the family in the timeline.
  /// The first listing description that was stated. Nil when none was.
  public var summary: String? {
    models.compactMap(\.summary).first { !$0.isEmpty }
  }

  /// The reasoning level, when every model that states one states the same. Nil when they disagree or none states one.
  public var reasoning: ReasoningLevel? {
    let levels = Set(models.compactMap(\.reasoning))
    return levels.count == 1 ? levels.first : nil
  }

  /// The announcement picture, then each related post's picture, once. At most eight.
  public var shots: [ReleaseShot] {
    var seen = Set<String>()
    var out: [ReleaseShot] = []
    func push(_ raw: String, _ url: URL, _ credit: ReleaseShot.Credit) {
      guard seen.insert(raw).inserted, out.count < 8 else { return }
      out.append(ReleaseShot(imageURL: url, credit: credit))
    }
    for model in models {
      if let image = model.announcementImageURL, let raw = model.announcementImageUrl, let credit = model.announcementURL {
        push(raw, image, .web(credit))
      }
    }
    // The gallery fills a large card, so it uses the story's full picture,
    // not the 144 px /api/thumb proxy the small rows use.
    for story in stories {
      guard let raw = story.imageUrl, let url = PaperOfDay.webURL(raw),
        url.scheme?.lowercased() == "https"
      else { continue }
      push(raw, url, .story(story.id))
    }
    return out
  }

  public func byline(_ lang: Lang) -> String {
    guard models.count > 1 else { return org }
    return "\(org) · \(models.count) \(lang == .vi ? "model" : "models")"
  }
}

/// The mark the server sends for an organization (`logo` on a release): a lab's mark on our own
/// host or a Hugging Face avatar. Only an absolute https URL counts; anything else is no logo, so
/// the row keeps its monogram.
public enum ProviderLogo {
  public static func url(_ raw: String?) -> URL? {
    guard let raw, !raw.isEmpty, let url = URL(string: raw), url.scheme?.lowercased() == "https",
      url.host() != nil
    else { return nil }
    return url
  }
}

/// The tile that stands for an organization while its logo loads, and when it has none: its
/// first two letters on one of `toneCount` colors, always the same for the same name.
public struct ProviderMonogram: Sendable, Equatable {
  public static let toneCount = 8
  public var letters: String
  public var tone: Int

  public init(org: String) {
    let plain = org.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }
    var scalars = String.UnicodeScalarView()
    scalars.append(contentsOf: plain.prefix(2))
    let two = String(scalars)
    letters = two.isEmpty ? "?" : two.prefix(1).uppercased() + String(two.dropFirst())
    var hash: UInt32 = 0
    for scalar in plain { hash = hash &* 31 &+ scalar.value }
    tone = Int(hash % UInt32(Self.toneCount))
  }
}

/// A reasoning level a listing stated on the model's name. Unknown text is not a level.
public enum ReasoningLevel: String, Decodable, Sendable, Equatable {
  case none, minimal, low, medium, high, xhigh, max

  /// English in both languages: model terms stay untranslated.
  public var label: String {
    switch self {
    case .none: "None"
    case .minimal: "Minimal"
    case .low: "Low"
    case .medium: "Medium"
    case .high: "High"
    case .xhigh: "Extra high"
    case .max: "Max"
    }
  }
}

/// One picture on a release page: the lab's announcement, or a related post. The credit is where a tap goes.
public struct ReleaseShot: Sendable, Equatable, Identifiable {
  public enum Credit: Sendable, Equatable {
    case web(URL)
    case story(String)
  }

  public var imageURL: URL
  public var credit: Credit
  public var id: String { imageURL.absoluteString }
}

/// One result a model's own card states (Hugging Face `model-index`).
public struct ModelBenchmark: Decodable, Sendable, Equatable, Identifiable {
  public var dataset: String
  public var metric: String
  public var value: Double

  public var id: String { "\(dataset)/\(metric)".lowercased() }
  /// "SWE-bench Verified · Resolved".
  public var label: String { "\(dataset) · \(metric)" }
}

public struct ReleasedModel: Decodable, Sendable, Equatable, Identifiable {
  public var key: String
  public var name: String
  public var license: String?
  public var params: Double?
  public var contextTokens: Double?
  public var priceInPerM: Double?
  public var priceOutPerM: Double?
  public var weightsUrl: String?
  public var apiUrl: String?
  /// The model's page on anyrouter.dev. Nil when AnyRouter does not list it.
  public var anyrouterUrl: String?
  /// The lab's announcement or paper, when the history source links one.
  public var sourceUrl: String?
  /// The lab's own release post, when the server found one.
  public var announcementUrl: String?
  /// The announcement page's og:image. Nil when the server has no picture.
  public var announcementImageUrl: String?
  /// The listing's own description. Nil when the server has none.
  public var summary: String?
  /// A reasoning level the listing stated. Nil when it stated none, or stated a word this build does not know.
  public var reasoning: ReasoningLevel?
  /// One stored X post that names the model, on x.com. Nil when there is none.
  public var xPostUrl: String?
  /// Empty when the card states none.
  public var benchmarks: [ModelBenchmark]
  /// Every leaderboard score, in the server's order. Empty from a server that only sends `benchmarks`.
  public var scores: [ModelScore]
  /// Same family, not on this page. Empty when the server names none.
  public var related: [RelatedModel]

  public var id: String { key }

  enum CodingKeys: String, CodingKey {
    case key, name, license, params, contextTokens, priceInPerM, priceOutPerM, weightsUrl, apiUrl, anyrouterUrl, sourceUrl, announcementUrl, announcementImageUrl, summary = "description", reasoning, xPostUrl, benchmarks, scores, related
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    key = try c.decode(String.self, forKey: .key)
    name = try c.decode(String.self, forKey: .name)
    license = (try? c.decodeIfPresent(String.self, forKey: .license)).flatMap { $0.isEmpty ? nil : $0 }
    params = try? c.decodeIfPresent(Double.self, forKey: .params)
    contextTokens = try? c.decodeIfPresent(Double.self, forKey: .contextTokens)
    priceInPerM = try? c.decodeIfPresent(Double.self, forKey: .priceInPerM)
    priceOutPerM = try? c.decodeIfPresent(Double.self, forKey: .priceOutPerM)
    weightsUrl = try? c.decodeIfPresent(String.self, forKey: .weightsUrl)
    apiUrl = try? c.decodeIfPresent(String.self, forKey: .apiUrl)
    anyrouterUrl = try? c.decodeIfPresent(String.self, forKey: .anyrouterUrl)
    sourceUrl = try? c.decodeIfPresent(String.self, forKey: .sourceUrl)
    announcementUrl = try? c.decodeIfPresent(String.self, forKey: .announcementUrl)
    announcementImageUrl = try? c.decodeIfPresent(String.self, forKey: .announcementImageUrl)
    summary = (try? c.decodeIfPresent(String.self, forKey: .summary)).flatMap { $0.isEmpty ? nil : $0 }
    reasoning = (try? c.decodeIfPresent(String.self, forKey: .reasoning)).flatMap(ReasoningLevel.init(rawValue:))
    xPostUrl = try? c.decodeIfPresent(String.self, forKey: .xPostUrl)
    benchmarks = (try? c.decodeLossy(ModelBenchmark.self, forKey: .benchmarks)) ?? []
    scores = (try? c.decodeLossy(ModelScore.self, forKey: .scores)) ?? []
    related = (try? c.decodeLossy(RelatedModel.self, forKey: .related)) ?? []
  }

  /// Every spec the app knows, stated or not, in one order: a detail table and both sides of a comparison.
  public func specRows(_ lang: Lang) -> [ModelSpecRow] {
    let vi = lang == .vi
    return [
      ModelSpecRow(id: "weights", label: vi ? "Trọng số" : "Weights", value: (weightsUrl == nil ? ModelKind.api : .openWeight).label),
      ModelSpecRow(id: "params", label: vi ? "Tham số" : "Parameters", value: params.map(ModelSpecFormat.params)),
      ModelSpecRow(id: "context", label: vi ? "Ngữ cảnh" : "Context", value: contextTokens.map(ModelSpecFormat.context)),
      ModelSpecRow(id: "price-in", label: vi ? "Giá vào / 1 triệu token" : "Input / 1M tokens", value: priceInPerM.map(ModelSpecFormat.usd)),
      ModelSpecRow(id: "price-out", label: vi ? "Giá ra / 1 triệu token" : "Output / 1M tokens", value: priceOutPerM.map(ModelSpecFormat.usd)),
      ModelSpecRow(id: "license", label: vi ? "Giấy phép" : "License", value: license),
      ModelSpecRow(id: "reasoning", label: "Reasoning", value: reasoning?.label),
    ]
  }

  /// The rows whose spec the source states: the detail screen shows no "Not published" row.
  public func publishedSpecRows(_ lang: Lang) -> [ModelSpecRow] {
    specRows(lang).filter { $0.value != nil }
  }

  public var weightsURL: URL? { PaperOfDay.webURL(weightsUrl) }
  public var apiURL: URL? { PaperOfDay.webURL(apiUrl) }
  public var anyrouterURL: URL? { PaperOfDay.webURL(anyrouterUrl) }
  public var sourceURL: URL? { PaperOfDay.webURL(sourceUrl) }
  public var announcementURL: URL? { PaperOfDay.webURL(announcementUrl) }

  /// The announcement's picture. Only an https URL, and only when the announcement itself is linked.
  public var announcementImageURL: URL? {
    guard announcementURL != nil, let url = PaperOfDay.webURL(announcementImageUrl),
      url.scheme?.lowercased() == "https"
    else { return nil }
    return url
  }

  /// The X post. A CDN host is not the post, so only x.com is opened.
  public var xPostURL: URL? {
    guard let url = PaperOfDay.webURL(xPostUrl), url.scheme?.lowercased() == "https",
      url.host?.lowercased() == "x.com"
    else { return nil }
    return url
  }

  public func specs(_ lang: Lang) -> [String] {
    let vi = lang == .vi
    var out: [String] = []
    if let params { out.append("\(ModelSpecFormat.params(params)) \(vi ? "tham số" : "params")") }
    if let contextTokens { out.append("\(ModelSpecFormat.context(contextTokens)) \(vi ? "ngữ cảnh" : "context")") }
    if let priceInPerM, let priceOutPerM {
      let input = ModelSpecFormat.usd(priceInPerM)
      let output = ModelSpecFormat.usd(priceOutPerM)
      out.append(vi ? "\(input) vào / \(output) ra mỗi 1 triệu token" : "\(input) in / \(output) out per 1M tokens")
    }
    if let license { out.append(license) }
    return out
  }
}

public struct ModelReleaseStory: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var title: String
  public var titleLang: Lang?
  /// The story's own picture, as the server sends it (`image_url`). Nil from an older server or a story with none: the row keeps its text layout.
  public var imageUrl: String?

  public func title(in lang: Lang) -> String? {
    titleLang == lang && !title.isEmpty ? title : nil
  }

  /// The row's thumbnail, through the same `/api/thumb` proxy the Today rows use. Nil with no picture.
  public func thumbURL(base: URL = APIClient.production) -> URL? {
    ThumbURL.url(base: base, itemId: id, image: imageUrl)
  }
}

public struct ModelSpecRow: Sendable, Equatable, Identifiable {
  public var id: String
  public var label: String
  public var value: String?

  public init(id: String, label: String, value: String?) {
    self.id = id
    self.label = label
    self.value = value
  }
}

public struct ModelComparison: Sendable, Equatable {
  public struct Row: Sendable, Equatable, Identifiable {
    public var id: String
    public var label: String
    public var left: String?
    public var right: String?
  }

  public var specs: [Row]
  public var benchmarks: [Row]

  public init(_ left: ReleasedModel, _ right: ReleasedModel, lang: Lang) {
    specs = zip(left.specRows(lang), right.specRows(lang)).map { a, b in
      Row(id: a.id, label: a.label, left: a.value, right: b.value)
    }
    var rows: [Row] = []
    for (side, model) in [left, right].enumerated() {
      for benchmark in model.benchmarks {
        let score = ModelSpecFormat.score(benchmark.value)
        if let at = rows.firstIndex(where: { $0.id == benchmark.id }) {
          if side == 1 { rows[at].right = score }
        } else {
          rows.append(Row(id: benchmark.id, label: benchmark.label, left: side == 0 ? score : nil, right: side == 1 ? score : nil))
        }
      }
    }
    benchmarks = rows
  }
}

public enum ModelSpecFormat {
  public static func notPublished(_ lang: Lang) -> String { lang == .vi ? "Chưa công bố" : "Not published" }

  public static func score(_ n: Double) -> String { trimmed(n, places: 3) }

  public static func params(_ n: Double) -> String {
    n >= 1e9 ? compact(n, unit: 1e9, suffix: "B") : compact(n, unit: 1e6, suffix: "M")
  }

  public static func context(_ n: Double) -> String {
    let binary = n.truncatingRemainder(dividingBy: 1024) == 0
    let k: Double = binary ? 1024 : 1000
    return n >= k * k ? compact(n, unit: k * k, suffix: "M") : compact(n, unit: k, suffix: "K")
  }

  public static func usd(_ n: Double) -> String {
    "$" + trimmed(n, places: n < 1 ? 3 : 2)
  }

  private static func compact(_ n: Double, unit: Double, suffix: String) -> String {
    let v = n / unit
    return (v >= 10 ? String(Int(v.rounded())) : trimmed(v, places: 1)) + suffix
  }

  private static func trimmed(_ n: Double, places: Int) -> String {
    var text = String(format: "%.\(places)f", n)
    if text.contains(".") {
      while text.hasSuffix("0") { text.removeLast() }
      if text.hasSuffix(".") { text.removeLast() }
    }
    return text
  }
}
