import Foundation

/// What the Models listing is narrowed to. The server filters (the list pages with "Show more", so a page is never
/// empty while older matches exist); `queryItems` is the whole contract with `/api/models`.
public struct ModelFilter: Codable, Hashable, Sendable {
  /// Flagship is a subset of Upstream, so the two are one choice.
  public enum Tier: String, Codable, CaseIterable, Sendable {
    case all, upstream, flagship

    /// English in both languages: model terms stay untranslated on the Models listing (owner, 2026-12-13).
    public var label: String {
      switch self {
      case .all: "All"
      case .upstream: "Upstream"
      case .flagship: ModelFilter.flagshipLabel
      }
    }
  }

  public enum Weights: String, Codable, CaseIterable, Sendable {
    case any, open, closed
  }

  /// The smallest context window a release must have.
  public enum Context: String, Codable, CaseIterable, Sendable {
    case any, k128, k200, m1

    public var minTokens: Int? {
      switch self {
      case .any: nil
      case .k128: 128_000
      case .k200: 200_000
      case .m1: 1_000_000
      }
    }

    public var label: String {
      switch self {
      case .any: "Any"
      case .k128: "≥128K"
      case .k200: "≥200K"
      case .m1: "≥1M"
      }
    }
  }

  /// The modality a release's stored task states. English in both languages, like the other model terms.
  /// `any` is the filter's "no kind" choice, not a badge.
  public enum TaskKind: String, Codable, CaseIterable, Sendable {
    case any, llm, decision, tts, stt, audio, image, video

    public var label: String {
      switch self {
      case .any: "Any"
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

  /// A range of parameter counts, in billions.
  public enum Size: String, Codable, CaseIterable, Sendable {
    case any, small, medium, large

    public var minBillions: Int? {
      switch self {
      case .any, .small: nil
      case .medium: 10
      case .large: 100
      }
    }

    public var maxBillions: Int? {
      switch self {
      case .any, .large: nil
      case .small: 10
      case .medium: 100
      }
    }

    public var label: String {
      switch self {
      case .any: "Any"
      case .small: "<10B"
      case .medium: "10–100B"
      case .large: ">100B"
      }
    }
  }

  public static let unfiltered = ModelFilter()
  /// The badge on a flagship row and the name of its filter: a model term, English in both languages.
  public static let flagshipLabel = "Flagship"

  /// Upstream: original releases by the lab that trained them, not fine-tunes or repackages. Flagship: a lab's top line.
  public var tier: Tier = .all
  /// Provider keys, as the server's `facets.labs` names them.
  public var labs: Set<String> = []
  public var weights: Weights = .any
  public var context: Context = .any
  public var size: Size = .any
  /// Modality (`llm`, `tts`, …). Not Open Weight vs API.
  public var taskKind: TaskKind = .any

  public init() {}

  public var isDefault: Bool { self == .unfiltered }

  /// How many of the six controls are set: what the button's badge shows.
  public var activeCount: Int {
    [tier != .all, !labs.isEmpty, weights != .any, context != .any, size != .any, taskKind != .any].filter { $0 }.count
  }

  /// The listing's query, in one fixed order so the same choice is the same URL.
  public var queryItems: [URLQueryItem] {
    var items: [URLQueryItem] = []
    if tier != .all { items.append(URLQueryItem(name: "filter", value: tier.rawValue)) }
    if !labs.isEmpty { items.append(URLQueryItem(name: "labs", value: labs.sorted().joined(separator: ","))) }
    if weights != .any { items.append(URLQueryItem(name: "weights", value: weights.rawValue)) }
    if taskKind != .any { items.append(URLQueryItem(name: "kind", value: taskKind.rawValue)) }
    if let tokens = context.minTokens { items.append(URLQueryItem(name: "ctx_min", value: String(tokens))) }
    if let low = size.minBillions { items.append(URLQueryItem(name: "params_min", value: String(low))) }
    if let high = size.maxBillions { items.append(URLQueryItem(name: "params_max", value: String(high))) }
    return items
  }

  /// The choice as saved on the device. An unreadable value, such as the old "flagship" tab, is no filter.
  public var stored: String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    return (try? encoder.encode(self)).flatMap { String(data: $0, encoding: .utf8) } ?? ""
  }

  public init(stored: String) {
    self = (try? JSONDecoder().decode(ModelFilter.self, from: Data(stored.utf8))) ?? .unfiltered
  }

  enum CodingKeys: String, CodingKey {
    case tier, labs, weights, context, size, taskKind
  }

  /// A save from before `taskKind` existed keeps the choices it did store.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    tier = try c.decodeIfPresent(Tier.self, forKey: .tier) ?? .all
    labs = try c.decodeIfPresent(Set<String>.self, forKey: .labs) ?? []
    weights = try c.decodeIfPresent(Weights.self, forKey: .weights) ?? .any
    context = try c.decodeIfPresent(Context.self, forKey: .context) ?? .any
    size = try c.decodeIfPresent(Size.self, forKey: .size) ?? .any
    taskKind = try c.decodeIfPresent(TaskKind.self, forKey: .taskKind) ?? .any
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(tier, forKey: .tier)
    try c.encode(labs, forKey: .labs)
    try c.encode(weights, forKey: .weights)
    try c.encode(context, forKey: .context)
    try c.encode(size, forKey: .size)
    try c.encode(taskKind, forKey: .taskKind)
  }

  /// The name of this choice's saved page: nil for no filter, else a short hash of the query (FNV-1a), which is safe in a file name.
  public var cacheName: String? {
    guard !isDefault else { return nil }
    var hash: UInt64 = 0xcbf2_9ce4_8422_2325
    for byte in queryItems.map({ "\($0.name)=\($0.value ?? "")" }).joined(separator: "&").utf8 {
      hash = (hash ^ UInt64(byte)) &* 0x100_0000_01b3
    }
    return String(hash, radix: 16)
  }

  /// The labs to offer: the server's, with a lab picked earlier that the latest facets no longer name, so it can still be cleared.
  public func labChoices(_ facets: [ModelLab]) -> [ModelLab] {
    let known = Set(facets.map(\.key))
    return facets + labs.subtracting(known).sorted().map { ModelLab(key: $0, name: $0, count: 0) }
  }

  public func toggling(lab key: String) -> ModelFilter {
    var next = self
    if !next.labs.insert(key).inserted { next.labs.remove(key) }
    return next
  }
}

/// One provider in the server's `facets.labs`, with how many releases it has in the whole history.
public struct ModelLab: Decodable, Hashable, Sendable, Identifiable {
  public var key: String
  public var name: String
  public var count: Int
  /// The server's mark, when it sends one. Nil from an older page: `logoURL` still knows a curated lab.
  public var logo: String?

  public var id: String { key }

  /// The mark to draw: the server's URL, else the curated file for this lab key.
  public var logoURL: URL? { ProviderLogo.url(logo) ?? LabMark.url(key: key) }

  public init(key: String, name: String, count: Int, logo: String? = nil) {
    self.key = key
    self.name = name
    self.count = count
    self.logo = logo
  }

  enum CodingKeys: String, CodingKey { case key, name, count, logo }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    key = try c.decode(String.self, forKey: .key)
    name = (try? c.decodeIfPresent(String.self, forKey: .name)).flatMap { $0.isEmpty ? nil : $0 } ?? key
    count = (try? c.decodeIfPresent(Int.self, forKey: .count)) ?? 0
    logo = try? c.decodeIfPresent(String.self, forKey: .logo)
  }
}

/// Curated marks already published at `aidr.today/media/providers`. The filter key is `labId`
/// (`worker/model-releases/logos.ts`), which is this slug for a major lab. An unknown key has no file,
/// so the chip keeps a monogram instead of requesting a missing image.
public enum LabMark {
  public static let version = 1

  public static let slugs: Set<String> = [
    "openai", "anthropic", "google", "meta", "mistral", "xai", "deepseek", "qwen",
    "microsoft", "nvidia", "cohere", "moonshotai", "zai", "minimax", "bytedance",
    "tencent", "apple", "thinkingmachines", "amazon", "ai21", "reka", "ibm",
    "stability", "blackforestlabs",
  ]

  public static func url(key: String) -> URL? {
    guard slugs.contains(key) else { return nil }
    return URL(string: "https://aidr.today/media/providers/\(key)-v\(version).png")
  }
}

/// What the server says about the whole history, sent with the first page only: the labs to offer, and how many models
/// state a context window (almost none, so far: a context filter would drop nearly everything).
public struct ModelFacets: Decodable, Sendable, Equatable {
  /// Fewer models than this state a context window: the filter sheet leaves the Context section out.
  public static let minKnownContext = 20

  public var labs: [ModelLab]
  public var contextKnown: Int

  enum CodingKeys: String, CodingKey { case labs, context }
  enum SpecKeys: String, CodingKey { case known }

  public init(labs: [ModelLab] = [], contextKnown: Int = 0) {
    self.labs = labs
    self.contextKnown = contextKnown
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    labs = (try? c.decodeLossy(ModelLab.self, forKey: .labs)) ?? []
    contextKnown = (try? c.nestedContainer(keyedBy: SpecKeys.self, forKey: .context))
      .flatMap { try? $0.decodeIfPresent(Int.self, forKey: .known) } ?? 0
  }

  public var offersContext: Bool { contextKnown >= Self.minKnownContext }
}
