import Foundation

/// GET /api/models?lang=&days=: model releases, newest day first
/// (apps/web/ALGORITHM.md §8b). Story titles are in `lang` where the story
/// has one, so the app keeps one copy per language.
public struct ModelReleasesPage: Decodable, Sendable, Equatable {
  /// The window the server answered for.
  public var days: Int?
  public var releases: [ModelRelease]

  enum CodingKeys: String, CodingKey { case days, releases }

  /// The days the app asks for: the server's default and its most.
  public static let window = 14

  public init(days: Int? = nil, releases: [ModelRelease]) {
    self.days = days
    self.releases = releases
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    days = try? c.decodeIfPresent(Int.self, forKey: .days)
    releases = try c.decodeLossy(ModelRelease.self, forKey: .releases)
  }

  /// The releases by day, in the server's order (newest day, then most important).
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

  /// The release a row opened, nil once it has left the window.
  public func release(id: String) -> ModelRelease? { releases.first { $0.id == id } }

  /// Every model but `key`, each with its organization, in screen order: what a model can be compared with.
  public func models(except key: String) -> [ListedModel] {
    releases.flatMap { release in
      release.models.filter { $0.key != key }.map { ListedModel(model: $0, org: release.org) }
    }
  }
}

/// A model with the organization of its release.
public struct ListedModel: Sendable, Equatable, Identifiable {
  public var model: ReleasedModel
  public var org: String
  public var id: String { model.key }

  public init(model: ReleasedModel, org: String) {
    self.model = model
    self.org = org
  }
}

public struct ModelReleaseDay: Sendable, Equatable, Identifiable {
  /// YYYY-MM-DD, an audience-zone day.
  public var date: String
  public var releases: [ModelRelease]
  public var id: String { date }
}

/// Where a model's weights are: on a model hub to download, or behind an API only.
public enum ModelKind: String, Decodable, Sendable, Equatable {
  case openWeight = "open-weight"
  case api

  public func label(_ lang: Lang) -> String {
    switch self {
    case .openWeight: lang == .vi ? "Trọng số mở" : "Open weights"
    case .api: "API"
    }
  }
}

/// One family of models from one organization on one day.
public struct ModelRelease: Decodable, Sendable, Equatable, Identifiable {
  /// "2026-12-03:org/family", stable.
  public var id: String
  public var family: String
  public var org: String
  public var date: String
  public var kind: ModelKind
  public var models: [ReleasedModel]
  public var stories: [ModelReleaseStory]

  enum CodingKeys: String, CodingKey { case id, family, org, date, kind, models, stories }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    family = try c.decode(String.self, forKey: .family)
    org = try c.decode(String.self, forKey: .org)
    date = try c.decode(String.self, forKey: .date)
    kind = try c.decode(ModelKind.self, forKey: .kind)
    models = try c.decodeLossy(ReleasedModel.self, forKey: .models)
    stories = try c.decodeLossy(ModelReleaseStory.self, forKey: .stories)
  }

  /// The first story about the release: the one its listing led to, when there is one.
  public var story: ModelReleaseStory? { stories.first }

  /// The stories about the release, in the server's order: a sideways swipe on one moves along these.
  public var storyIDs: [String] { stories.map(\.id) }

  /// "fernlab" or "fernlab · 2 models": the line under the family in the timeline.
  public func byline(_ lang: Lang) -> String {
    guard models.count > 1 else { return org }
    return "\(org) · \(models.count) \(lang == .vi ? "model" : "models")"
  }
}

/// The tile that stands for an organization: its first two letters on one of
/// `toneCount` colors, always the same for the same name. Vendor logos are
/// trademarks and are not bundled or hotlinked (apps/web model-mark.ts).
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

/// One result a model's own card states (Hugging Face `model-index`).
public struct ModelBenchmark: Decodable, Sendable, Equatable, Identifiable {
  public var dataset: String
  public var metric: String
  public var value: Double

  public var id: String { "\(dataset)/\(metric)".lowercased() }
  /// "SWE-bench Verified · Resolved".
  public var label: String { "\(dataset) · \(metric)" }
}

/// One model of a release. Every spec is what the listing states; nil when it did not say.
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
  /// Empty when the card states none.
  public var benchmarks: [ModelBenchmark]

  public var id: String { key }

  enum CodingKeys: String, CodingKey {
    case key, name, license, params, contextTokens, priceInPerM, priceOutPerM, weightsUrl, apiUrl, benchmarks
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
    benchmarks = (try? c.decodeLossy(ModelBenchmark.self, forKey: .benchmarks)) ?? []
  }

  /// Every spec the app knows, stated or not, in one order: a detail table and both sides of a comparison.
  public func specRows(_ lang: Lang) -> [ModelSpecRow] {
    let vi = lang == .vi
    return [
      ModelSpecRow(id: "weights", label: vi ? "Trọng số" : "Weights", value: (weightsUrl == nil ? ModelKind.api : .openWeight).label(lang)),
      ModelSpecRow(id: "params", label: vi ? "Tham số" : "Parameters", value: params.map(ModelSpecFormat.params)),
      ModelSpecRow(id: "context", label: vi ? "Ngữ cảnh" : "Context", value: contextTokens.map(ModelSpecFormat.context)),
      ModelSpecRow(id: "price-in", label: vi ? "Giá vào / 1 triệu token" : "Input / 1M tokens", value: priceInPerM.map(ModelSpecFormat.usd)),
      ModelSpecRow(id: "price-out", label: vi ? "Giá ra / 1 triệu token" : "Output / 1M tokens", value: priceOutPerM.map(ModelSpecFormat.usd)),
      ModelSpecRow(id: "license", label: vi ? "Giấy phép" : "License", value: license),
    ]
  }

  /// Where to download the weights. Nil unless it is http(s).
  public var weightsURL: URL? { PaperOfDay.webURL(weightsUrl) }
  /// The model's API listing. Nil unless it is http(s).
  public var apiURL: URL? { PaperOfDay.webURL(apiUrl) }

  /// The stated specs as short phrases in `lang`, as the web's `modelSpecs` writes them.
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

/// A story about the release. Its title is in the asked language when the
/// story has one there; `titleLang` says which.
public struct ModelReleaseStory: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var title: String
  public var titleLang: Lang?

  /// The title when it is in `lang`, else nil: a Vietnamese screen never shows an English headline.
  public func title(in lang: Lang) -> String? {
    titleLang == lang && !title.isEmpty ? title : nil
  }
}

/// One spec of a model. `value` is nil when the listing did not state it.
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

/// Two models side by side: every spec, then every benchmark either card
/// states. A side that did not state a value is nil, never a guess.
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

/// Ports of formatParams, formatContext and usd in apps/web/src/lib/model-releases.ts.
public enum ModelSpecFormat {
  /// What a cell says when the source stated nothing.
  public static func notPublished(_ lang: Lang) -> String { lang == .vi ? "Chưa công bố" : "Not published" }

  /// A benchmark number as the card wrote it, to three places: "71.2", "0.853", "88".
  public static func score(_ n: Double) -> String { trimmed(n, places: 3) }

  /// 56823261843 is "57B", 7615616512 is "7.6B", 494032768 is "494M".
  public static func params(_ n: Double) -> String {
    n >= 1e9 ? compact(n, unit: 1e9, suffix: "B") : compact(n, unit: 1e6, suffix: "M")
  }

  /// Binary when the API gives a power of two (131072 is "128K"), else decimal (200000 is "200K").
  public static func context(_ n: Double) -> String {
    let binary = n.truncatingRemainder(dividingBy: 1024) == 0
    let k: Double = binary ? 1024 : 1000
    return n >= k * k ? compact(n, unit: k * k, suffix: "M") : compact(n, unit: k, suffix: "K")
  }

  /// "$0.15", "$2.5", "$0".
  public static func usd(_ n: Double) -> String {
    "$" + trimmed(n, places: n < 1 ? 3 : 2)
  }

  private static func compact(_ n: Double, unit: Double, suffix: String) -> String {
    let v = n / unit
    return (v >= 10 ? String(Int(v.rounded())) : trimmed(v, places: 1)) + suffix
  }

  /// `Number(n.toFixed(places))`: rounded, with no trailing zeros.
  private static func trimmed(_ n: Double, places: Int) -> String {
    var text = String(format: "%.\(places)f", n)
    if text.contains(".") {
      while text.hasSuffix("0") { text.removeLast() }
      if text.hasSuffix(".") { text.removeLast() }
    }
    return text
  }
}
