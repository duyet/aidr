import CoreGraphics
import Foundation

/// The colors behind the cover, day and end pages: a 3 by 3 grid of colors
/// read from the day's lead picture, or built from its topic when the picture
/// says nothing (a gray chart, a link card).
public enum BriefSwatch {
  public struct RGB: Equatable, Sendable {
    public var r: Double
    public var g: Double
    public var b: Double

    public init(r: Double, g: Double, b: Double) {
      self.r = r
      self.g = g
      self.b = b
    }

    /// "#rrggbb"
    init(hex: String) {
      let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
      let value = UInt64(digits, radix: 16) ?? 0
      self.init(
        r: Double((value >> 16) & 0xff) / 255, g: Double((value >> 8) & 0xff) / 255,
        b: Double(value & 0xff) / 255)
    }

    init(h: Double, s: Double, v: Double) {
      let c = v * s
      let sector = h * 6
      let x = c * (1 - abs(sector.truncatingRemainder(dividingBy: 2) - 1))
      let m = v - c
      let (r, g, b): (Double, Double, Double) =
        switch Int(sector) % 6 {
        case 0: (c, x, 0)
        case 1: (x, c, 0)
        case 2: (0, c, x)
        case 3: (0, x, c)
        case 4: (x, 0, c)
        default: (c, 0, x)
        }
      self.init(r: r + m, g: g + m, b: b + m)
    }

    var hsv: (h: Double, s: Double, v: Double) {
      let high = max(r, g, b)
      let low = min(r, g, b)
      let spread = high - low
      var hue = 0.0
      if spread > 0 {
        if high == r {
          hue = ((g - b) / spread).truncatingRemainder(dividingBy: 6)
        } else if high == g {
          hue = (b - r) / spread + 2
        } else {
          hue = (r - g) / spread + 4
        }
        hue /= 6
        if hue < 0 { hue += 1 }
      }
      return (hue, high == 0 ? 0 : spread / high, high)
    }

    /// False for grays, near-black and near-white: a hue read from those is noise.
    public var isColorful: Bool {
      let (_, s, v) = hsv
      return s >= 0.12 && v > 0.12
    }

    /// The same hue, lifted so a faint wash of it still reads as that color.
    public var vivid: RGB {
      let (h, s, v) = hsv
      return RGB(h: h, s: min(max(s, 0.55), 1), v: min(max(v, 0.8), 0.95))
    }

    /// The hue turned a little, for the neighbors of a topic color.
    func rotated(by turn: Double) -> RGB {
      let (h, s, v) = hsv
      return RGB(h: (h + turn).truncatingRemainder(dividingBy: 1), s: s, v: v)
    }
  }

  public static let side = 3
  static let signal = RGB(hex: "#f5c518")

  /// The average color of each of the 3 by 3 cells of `image`, row by row from
  /// the top. Empty when the image cannot be read.
  public static func grid(of image: CGImage) -> [RGB] {
    let cells = side
    let n = cells * 4
    var pixels = [UInt8](repeating: 0, count: n * n * 4)
    guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return [] }
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
      guard
        let context = CGContext(
          data: buffer.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
          space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return false }
      context.interpolationQuality = .high
      context.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
      return true
    }
    guard drawn else { return [] }
    var out: [RGB] = []
    for row in 0..<cells {
      for column in 0..<cells {
        var sum = (r: 0.0, g: 0.0, b: 0.0)
        var weight = 0.0
        for y in row * 4..<(row + 1) * 4 {
          for x in column * 4..<(column + 1) * 4 {
            let i = (y * n + x) * 4
            let alpha = Double(pixels[i + 3]) / 255
            guard alpha > 0 else { continue }
            sum.r += Double(pixels[i]) / 255
            sum.g += Double(pixels[i + 1]) / 255
            sum.b += Double(pixels[i + 2]) / 255
            weight += alpha
          }
        }
        out.append(weight > 0 ? RGB(r: sum.r / weight, g: sum.g / weight, b: sum.b / weight) : RGB(r: 0.5, g: 0.5, b: 0.5))
      }
    }
    return out
  }

  /// Nine colors for the mesh. A colorful cell of the picture keeps its own
  /// hue; a gray one, or no picture at all, takes the topic's. The brand
  /// yellow glows in one corner. A topic with no hue (the neutral gray)
  /// uses the yellow instead of a hue read from gray.
  public static func cells(sample: [RGB]?, tint: TopicColor?) -> [RGB] {
    let topic = tint.map { RGB(hex: $0.dark) }
    let base = topic.flatMap { $0.isColorful ? $0 : nil } ?? signal
    let neighbor = base.rotated(by: 0.08)
    let pattern = [base, neighbor, signal, neighbor, base, neighbor, base, neighbor, base]
    guard let sample, sample.count == side * side else { return pattern }
    return zip(sample, pattern).map { $0.isColorful ? $0.vivid : $1 }
  }
}
