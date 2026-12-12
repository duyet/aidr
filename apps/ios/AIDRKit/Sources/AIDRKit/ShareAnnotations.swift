import CoreGraphics
import Foundation

public enum ShareInk: String, CaseIterable, Identifiable, Sendable, Equatable {
  case white, black, red, orange, yellow, green, blue, pink

  public var id: String { rawValue }

  public var hex: String {
    switch self {
    case .white: "#ffffff"
    case .black: "#111111"
    case .red: "#ef4444"
    case .orange: "#f97316"
    case .yellow: "#facc15"
    case .green: "#22c55e"
    case .blue: "#3b82f6"
    case .pink: "#ec4899"
    }
  }

  public func name(_ lang: Lang) -> String {
    switch self {
    case .white: lang == .vi ? "Trắng" : "White"
    case .black: lang == .vi ? "Đen" : "Black"
    case .red: lang == .vi ? "Đỏ" : "Red"
    case .orange: lang == .vi ? "Cam" : "Orange"
    case .yellow: lang == .vi ? "Vàng" : "Yellow"
    case .green: lang == .vi ? "Xanh lá" : "Green"
    case .blue: lang == .vi ? "Xanh dương" : "Blue"
    case .pink: lang == .vi ? "Hồng" : "Pink"
    }
  }
}

public struct ShareStroke: Equatable, Sendable {
  public static let widthRange: ClosedRange<Double> = 0.004...0.04

  public var points: [CGPoint]
  public var color: ShareInk
  public var width: Double
}

public struct ShareLabel: Equatable, Sendable, Identifiable {
  public static let scaleRange: ClosedRange<Double> = 0.5...3

  public let id: UUID
  public var text: String
  public var center: CGPoint
  public var color: ShareInk
  public var scale: Double

  public func fontSize(cardWidth: CGFloat) -> CGFloat {
    cardWidth * 0.06 * CGFloat(scale)
  }

  public func boxSize(cardWidth: CGFloat) -> CGSize {
    let font = fontSize(cardWidth: cardWidth)
    let limit = cardWidth * 0.9
    let raw = CGFloat(text.count) * font * 0.6 + font
    let lines = max((raw / limit).rounded(.up), 1)
    return CGSize(width: min(raw, limit), height: font * 1.3 * lines)
  }
}

public struct ShareAnnotations: Equatable, Sendable {
  public static let maxLabelLength = 80

  private enum Entry: Equatable, Sendable {
    case stroke
    case label(UUID)
  }

  public private(set) var strokes: [ShareStroke] = []
  public private(set) var labels: [ShareLabel] = []
  private var order: [Entry] = []

  public init() {}

  public var isEmpty: Bool { strokes.isEmpty && labels.isEmpty }

  public static func clamp(_ point: CGPoint) -> CGPoint {
    CGPoint(x: min(max(point.x, 0), 1), y: min(max(point.y, 0), 1))
  }

  public func label(_ id: UUID) -> ShareLabel? {
    labels.first { $0.id == id }
  }

  public mutating func addStroke(points: [CGPoint], color: ShareInk, width: Double) {
    guard !points.isEmpty else { return }
    let clamped = points.map(Self.clamp)
    let range = ShareStroke.widthRange
    strokes.append(ShareStroke(points: clamped, color: color, width: min(max(width, range.lowerBound), range.upperBound)))
    order.append(.stroke)
  }

  @discardableResult
  public mutating func addLabel(text: String, color: ShareInk, scale: Double = 1) -> UUID? {
    let trimmed = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxLabelLength))
    guard !trimmed.isEmpty else { return nil }
    let label = ShareLabel(
      id: UUID(), text: trimmed, center: CGPoint(x: 0.5, y: 0.5), color: color, scale: Self.clampScale(scale))
    labels.append(label)
    order.append(.label(label.id))
    return label.id
  }

  public mutating func moveLabel(_ id: UUID, to center: CGPoint) {
    guard let index = labels.firstIndex(where: { $0.id == id }) else { return }
    labels[index].center = Self.clamp(center)
  }

  public mutating func setLabelColor(_ color: ShareInk, for id: UUID) {
    guard let index = labels.firstIndex(where: { $0.id == id }) else { return }
    labels[index].color = color
  }

  public mutating func setLabelScale(_ scale: Double, for id: UUID) {
    guard let index = labels.firstIndex(where: { $0.id == id }) else { return }
    labels[index].scale = Self.clampScale(scale)
  }

  public mutating func removeLabel(_ id: UUID) {
    labels.removeAll { $0.id == id }
    order.removeAll { $0 == .label(id) }
  }

  public mutating func undo() {
    guard let last = order.popLast() else { return }
    switch last {
    case .stroke:
      strokes.removeLast()
    case .label(let id):
      labels.removeAll { $0.id == id }
    }
  }

  public mutating func clear() {
    strokes = []
    labels = []
    order = []
  }

  public func label(at point: CGPoint, cardSize: CGSize) -> ShareLabel? {
    var best: ShareLabel?
    var bestDistance = CGFloat.infinity
    for label in labels.reversed() {
      let box = label.boxSize(cardWidth: cardSize.width)
      let dx = abs(label.center.x - point.x) * cardSize.width
      let dy = abs(label.center.y - point.y) * cardSize.height
      guard dx <= max(box.width / 2, 22), dy <= max(box.height / 2, 22) else { continue }
      let distance = dx * dx + dy * dy
      if distance < bestDistance {
        best = label
        bestDistance = distance
      }
    }
    return best
  }

  private static func clampScale(_ scale: Double) -> Double {
    let range = ShareLabel.scaleRange
    return min(max(scale, range.lowerBound), range.upperBound)
  }
}
