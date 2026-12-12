
import SwiftUI

public struct BrandGlyph: Shape {
  public enum Part: Sendable { case whole, dot, comma }

  public static let aspect: CGFloat = 0.2773

  private let part: Part

  public init(_ part: Part = .whole) {
    self.part = part
  }

  public func path(in rect: CGRect) -> Path {
    let width: CGFloat = 14.3
    let height: CGFloat = 51.56
    let scale = min(rect.width / width, rect.height / height)
    let left = rect.midX - width * scale / 2
    let top = rect.midY - height * scale / 2
    func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: left + x * scale, y: top + y * scale)
    }
    var path = Path()
    if part != .comma {
      path.move(to: at(14.3, 13.8))
      path.addLine(to: at(0.2, 13.8))
      path.addLine(to: at(0.2, 0))
      path.addLine(to: at(14.3, 0))
      path.addLine(to: at(14.3, 13.8))
      path.closeSubpath()
    }
    if part != .dot {
      path.move(to: at(14.3, 22.36))
      path.addLine(to: at(14.3, 32.86))
      path.addQuadCurve(to: at(13.1, 43.16), control: at(14.3, 38.66))
      path.addQuadCurve(to: at(9, 51.56), control: at(11.8, 47.66))
      path.addLine(to: at(9, 51.56))
      path.addLine(to: at(0, 51.56))
      path.addQuadCurve(to: at(4.9, 43.56), control: at(3.2, 47.56))
      path.addQuadCurve(to: at(6.5, 36.06), control: at(6.5, 39.56))
      path.addLine(to: at(6.5, 36.06))
      path.addLine(to: at(0.2, 36.06))
      path.addLine(to: at(0.2, 22.36))
      path.addLine(to: at(14.3, 22.36))
      path.closeSubpath()
    }
    return path
  }
}
