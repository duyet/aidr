import Foundation

/// One benchmark, as `/api/models` `benchmark_defs` names it.
public struct BenchmarkDef: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var label: String
  public var unit: String
  public var higherIsBetter: Bool
  public var category: String

  public init(id: String, label: String, unit: String, higherIsBetter: Bool, category: String) {
    self.id = id
    self.label = label
    self.unit = unit
    self.higherIsBetter = higherIsBetter
    self.category = category
  }
}

/// One leaderboard score. `source` is `aa`, `epoch` or `card`.
public struct ModelScore: Decodable, Sendable, Equatable, Identifiable {
  public var benchmark: String
  public var source: String
  public var value: Double
  public var asOf: String
  public var url: String?
  public var cost: Double?

  public var id: String { "\(benchmark)/\(source)" }

  public init(benchmark: String, source: String, value: Double, asOf: String, url: String? = nil, cost: Double? = nil) {
    self.benchmark = benchmark
    self.source = source
    self.value = value
    self.asOf = asOf
    self.url = url
    self.cost = cost
  }
}

/// Another model of the same family, sent when it is not already on the page.
public struct RelatedModel: Decodable, Sendable, Equatable, Identifiable {
  public var key: String
  public var name: String
  public var org: String
  public var priceInPerM: Double?
  public var priceOutPerM: Double?
  public var scores: [ModelScore]

  public var id: String { key }
}

/// A model drawn on the benchmark and Pareto charts.
public struct ModelChartModel: Sendable, Equatable, Identifiable {
  public var key: String
  public var name: String
  public var org: String
  public var scores: [ModelScore]
  public var priceInPerM: Double?
  public var priceOutPerM: Double?

  public var id: String { key }

  public init(
    key: String, name: String, org: String, scores: [ModelScore], priceInPerM: Double? = nil, priceOutPerM: Double? = nil
  ) {
    self.key = key
    self.name = name
    self.org = org
    self.scores = scores
    self.priceInPerM = priceInPerM
    self.priceOutPerM = priceOutPerM
  }
}

public struct ModelChartBar: Sendable, Equatable, Identifiable {
  public var benchmark: String
  public var label: String
  public var source: String
  public var modelKey: String
  public var modelName: String
  public var value: Double

  public var id: String { "\(benchmark)/\(modelKey)" }
}

public struct ParetoPoint: Sendable, Equatable, Identifiable {
  public var key: String
  public var name: String
  public var x: Double
  public var y: Double
  public var frontier: Bool

  public var id: String { key }
}

/// The score-versus-cost chart from `GET /api/models/pareto`.
public struct ModelParetoChart: Decodable, Sendable, Equatable {
  public var benchmark: BenchmarkDef
  public var source: String
  public var xKind: String
  public var attractive: Region?
  public var points: [ServerPoint]

  public struct Region: Decodable, Sendable, Equatable {
    public var xMax: Double
    public var yMin: Double
  }

  public struct ServerPoint: Decodable, Sendable, Equatable, Identifiable {
    public var model: Named
    public var x: Double
    public var y: Double
    public var frontier: Bool

    public var id: String { model.key }

    public struct Named: Decodable, Sendable, Equatable {
      public var key: String
      public var name: String
      public var org: String
    }
  }

  /// Frontier, the named models, then the cheapest of the rest, capped so a phone can label them.
  public func drawn(highlighting keys: Set<String>, limit: Int = 40) -> [ParetoPoint] {
    let wanted = points.filter { $0.frontier || keys.contains($0.model.key) }
    let rest = points.filter { !$0.frontier && !keys.contains($0.model.key) }.sorted { $0.x < $1.x }
    let room = max(0, limit - wanted.count)
    return (wanted + rest.prefix(room)).map {
      ParetoPoint(key: $0.model.key, name: $0.model.name, x: $0.x, y: $0.y, frontier: $0.frontier)
    }
  }
}

public enum ModelChartMath {
  /// Shared top of a bar row. Percents stay on 0–100 so a 76 does not look like a 100,
  /// fractions stay on 0–1, and a score past 100 uses the highest value.
  public static func barTop(_ values: [Double]) -> Double {
    let maxValue = values.max() ?? 0
    if maxValue <= 1 { return 1 }
    if maxValue <= 100 { return 100 }
    return maxValue
  }

  /// Artificial Analysis blends input and output 3:1. Nil unless both are stated.
  public static func blendedPrice(_ input: Double?, _ output: Double?) -> Double? {
    guard let input, let output, input >= 0, output >= 0 else { return nil }
    let price = (3 * input + output) / 4
    return price > 0 ? price : nil
  }

  /// Non-dominated keys. Same rule as the server's `paretoFrontier`: a point
  /// stays when nothing else is no more expensive and strictly better.
  public static func frontier(_ points: [ParetoPoint], higherIsBetter: Bool = true) -> Set<String> {
    let sign: Double = higherIsBetter ? 1 : -1
    let sorted = points.sorted { a, b in
      if a.x != b.x { return a.x < b.x }
      return sign * a.y > sign * b.y
    }
    var keys = Set<String>()
    var bestY = -Double.infinity
    var i = 0
    while i < sorted.count {
      var end = i
      while end < sorted.count, sorted[end].x == sorted[i].x { end += 1 }
      let groupBest = sign * sorted[i].y
      if groupBest > bestY {
        var j = i
        while j < end, sign * sorted[j].y == groupBest {
          keys.insert(sorted[j].key)
          j += 1
        }
        bestY = groupBest
      }
      i = end
    }
    return keys
  }

  /// The focus model, then up to three relatives: sizes in its release, then
  /// the same family on this page, then the related models the server named.
  public static func series(focus: ReleasedModel, release: ModelRelease, page: ModelReleasesPage, limit: Int = 4) -> [ModelChartModel] {
    var out: [ModelChartModel] = []
    var seen = Set<String>()
    func add(_ model: ModelChartModel) {
      guard out.count < limit, seen.insert(model.key).inserted else { return }
      out.append(model)
    }
    add(ModelChartModel(key: focus.key, name: focus.name, org: release.org, scores: focus.scores, priceInPerM: focus.priceInPerM, priceOutPerM: focus.priceOutPerM))
    for model in release.models where model.key != focus.key {
      add(ModelChartModel(key: model.key, name: model.name, org: release.org, scores: model.scores, priceInPerM: model.priceInPerM, priceOutPerM: model.priceOutPerM))
    }
    for other in page.releases where other.org == release.org && other.family == release.family {
      for model in other.models {
        add(ModelChartModel(key: model.key, name: model.name, org: other.org, scores: model.scores, priceInPerM: model.priceInPerM, priceOutPerM: model.priceOutPerM))
      }
    }
    for model in focus.related {
      add(ModelChartModel(key: model.key, name: model.name, org: model.org, scores: model.scores, priceInPerM: model.priceInPerM, priceOutPerM: model.priceOutPerM))
    }
    return out
  }

  /// One source per benchmark, never mixed. Prefer Artificial Analysis, then Epoch, then the model's own card.
  public static func bars(_ models: [ModelChartModel], defs: [BenchmarkDef]) -> [ModelChartBar] {
    let labels = Dictionary(uniqueKeysWithValues: defs.map { ($0.id, $0.label) })
    let order = Dictionary(uniqueKeysWithValues: defs.enumerated().map { ($1.id, $0) })
    let focus = models.first
    var rows: [ModelChartBar] = []
    let benchmarks = focus?.scores.map(\.benchmark) ?? []
    var seen = Set<String>()
    for benchmark in benchmarks where seen.insert(benchmark).inserted {
      let source = ["aa", "epoch", "card"].first { source in
        focus?.scores.contains { $0.benchmark == benchmark && $0.source == source } == true
      }
      guard let source else { continue }
      for model in models {
        guard let score = model.scores.first(where: { $0.benchmark == benchmark && $0.source == source }) else { continue }
        rows.append(
          ModelChartBar(
            benchmark: benchmark, label: labels[benchmark] ?? benchmark, source: source, modelKey: model.key, modelName: model.name,
            value: score.value))
      }
    }
    return rows.sorted { a, b in
      let ao = order[a.benchmark] ?? 999
      let bo = order[b.benchmark] ?? 999
      if ao != bo { return ao < bo }
      return a.modelName < b.modelName
    }
  }

  /// Score against blended price for the focus model's first Artificial Analysis score, else its first score.
  public static func localPareto(_ models: [ModelChartModel], defs: [BenchmarkDef]) -> (benchmark: String, points: [ParetoPoint])? {
    guard let focus = models.first else { return nil }
    let benchmark =
      focus.scores.first { $0.source == "aa" }?.benchmark ?? focus.scores.first?.benchmark
    guard let benchmark else { return nil }
    let higher = defs.first { $0.id == benchmark }?.higherIsBetter ?? true
    let source = focus.scores.first { $0.benchmark == benchmark }?.source
    guard let source else { return nil }
    let raw: [ParetoPoint] = models.compactMap { model in
      guard let score = model.scores.first(where: { $0.benchmark == benchmark && $0.source == source }),
        let price = blendedPrice(model.priceInPerM, model.priceOutPerM)
      else { return nil }
      return ParetoPoint(key: model.key, name: model.name, x: price, y: score.value, frontier: false)
    }
    guard raw.count >= 2 else { return nil }
    let on = frontier(raw, higherIsBetter: higher)
    return (benchmark, raw.map { ParetoPoint(key: $0.key, name: $0.name, x: $0.x, y: $0.y, frontier: on.contains($0.key)) })
  }
}
