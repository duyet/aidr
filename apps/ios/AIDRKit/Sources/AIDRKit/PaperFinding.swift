import CoreGraphics
import Foundation

/// The picture of a paper's main result. The server checks every number against
/// the paper; the app only draws it. The web draws the same JSON.
public struct PaperFinding: Decodable, Sendable, Equatable {
  public struct Axis: Decodable, Sendable, Equatable {
    public var label: String
    public var unit: String

    public var title: String { unit.isEmpty ? label : "\(label), \(unit)" }
  }

  public struct Point: Decodable, Sendable, Equatable {
    public var label: String
    public var x: Double
    public var y: Double
    public var main: Bool?
  }

  public struct Series: Decodable, Sendable, Equatable {
    public var label: String
    public var values: [Double]
    public var main: Bool?
  }

  public struct Bar: Decodable, Sendable, Equatable {
    public var label: String
    public var value: Double
    public var main: Bool?
  }

  public struct Split: Decodable, Sendable, Equatable {
    public var label: String
    public var unit: String
    public var bars: [Bar]
  }

  public enum Picture: Sendable, Equatable {
    case scatter(x: Axis, y: Axis, points: [Point])
    case lines(scale: String, ticks: [String], y: Axis, series: [Series])
    case dots(total: Int, filled: Int, says: String, split: Split?)
    case bars(y: Axis, bars: [Bar])
  }

  public var title: String
  public var caption: String
  public var picture: Picture

  private struct Scale: Decodable {
    var label: String
    var ticks: [String]
  }

  enum CodingKeys: String, CodingKey {
    case kind, title, caption, x, y, points, series, total, filled, says, split, bars
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    title = try c.decode(String.self, forKey: .title)
    caption = try c.decode(String.self, forKey: .caption)
    func broken(_ why: String) -> DecodingError {
      .dataCorruptedError(forKey: .kind, in: c, debugDescription: why)
    }
    switch try c.decode(String.self, forKey: .kind) {
    case "scatter":
      let points = try c.decode([Point].self, forKey: .points)
      guard points.count > 1 else { throw broken("too few points") }
      picture = .scatter(
        x: try c.decode(Axis.self, forKey: .x), y: try c.decode(Axis.self, forKey: .y), points: points)
    case "lines":
      let scale = try c.decode(Scale.self, forKey: .x)
      let series = try c.decode([Series].self, forKey: .series)
      guard scale.ticks.count > 1, !series.isEmpty, series.allSatisfy({ $0.values.count == scale.ticks.count })
      else { throw broken("a line needs one value for each tick") }
      picture = .lines(
        scale: scale.label, ticks: scale.ticks, y: try c.decode(Axis.self, forKey: .y), series: series)
    case "dots":
      let total = try c.decode(Int.self, forKey: .total)
      let filled = try c.decode(Int.self, forKey: .filled)
      guard (1...100).contains(total), (0...total).contains(filled) else { throw broken("dots out of range") }
      picture = .dots(
        total: total, filled: filled, says: try c.decode(String.self, forKey: .says),
        split: try c.decodeIfPresent(Split.self, forKey: .split))
    case "bars":
      let bars = try c.decode([Bar].self, forKey: .bars)
      guard !bars.isEmpty else { throw broken("no bars") }
      picture = .bars(y: try c.decode(Axis.self, forKey: .y), bars: bars)
    default:
      throw broken("unknown picture")
    }
  }
}

/// One finding for each language. One that does not decode is nil and never
/// costs the paper, or the other language.
public struct PaperFindings: Decodable, Sendable, Equatable {
  public var en: PaperFinding?
  public var vi: PaperFinding?

  enum CodingKeys: String, CodingKey { case en, vi }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    en = try? c.decodeIfPresent(PaperFinding.self, forKey: .en)
    vi = try? c.decodeIfPresent(PaperFinding.self, forKey: .vi)
  }
}

/// The axis of a finding: powers of ten when positive values span more than
/// thirty times, else round steps. The same rule as `paper-finding.ts`.
public struct FindingScale: Sendable, Equatable {
  public let isLog: Bool
  public let ticks: [Double]

  public init(_ values: [Double], fromZero: Bool) {
    let lo = values.min() ?? 0
    let hi = values.max() ?? 1
    if lo > 0, hi / lo > 30 {
      isLog = true
      ticks = (Int(log10(lo).rounded(.down))...Int(log10(hi).rounded(.up))).map { pow(10, Double($0)) }
      return
    }
    isLog = false
    let pad = (hi - lo) * 0.08
    let from = fromZero && lo >= 0 ? 0 : (lo >= 0 ? max(0, lo - pad) : lo - pad)
    let to = hi + pad
    let span = to > from ? to - from : max(abs(to), 1)
    let raw = span / 4
    let magnitude = pow(10, log10(raw).rounded(.down))
    let step = ([1, 2, 2.5, 5].map { $0 * magnitude }.first { $0 >= raw }) ?? 10 * magnitude
    let first = Int((from / step).rounded(.down))
    let last = max(first + 1, Int((to / step).rounded(.up)))
    ticks = (first...last).map { Double($0) * step }
  }

  /// Where a value lies on the axis, 0 to 1.
  public func at(_ value: Double) -> Double {
    guard let first = ticks.first, let last = ticks.last, last > first else { return 0 }
    if isLog { return (log10(value) - log10(first)) / (log10(last) - log10(first)) }
    return (value - first) / (last - first)
  }
}

/// Places a name beside each dot: right, left, above or below, the first spot
/// inside the plot and off every dot and name placed so far.
public enum FindingLabels {
  public static func place(
    dots: [CGPoint], sizes: [CGSize], first: Int?, in box: CGRect, gap: CGFloat = 9
  ) -> [CGRect?] {
    var taken = dots.map { CGRect(x: $0.x - 6, y: $0.y - 6, width: 12, height: 12) }
    var out = [CGRect?](repeating: nil, count: dots.count)
    let order = [first].compactMap { $0 } + dots.indices.filter { $0 != first }
    for i in order {
      let dot = dots[i]
      let size = sizes[i]
      let spots = [
        CGPoint(x: dot.x + gap, y: dot.y - size.height / 2),
        CGPoint(x: dot.x - gap - size.width, y: dot.y - size.height / 2),
        CGPoint(x: dot.x - size.width / 2, y: dot.y - gap - size.height),
        CGPoint(x: dot.x - size.width / 2, y: dot.y + gap),
      ].map { CGRect(origin: $0, size: size) }
      let free = spots.first { spot in
        box.contains(spot) && !taken.indices.contains { $0 != i && taken[$0].intersects(spot) }
      }
      guard let free else { continue }
      out[i] = free
      taken.append(free)
    }
    return out
  }
}
