import CoreGraphics
import Foundation
import os

/// A color as three 0...1 channels, light enough to compute with and plain
/// enough to cross threads.
public struct AmbientTint: Equatable, Hashable, Sendable {
  public var red: Double
  public var green: Double
  public var blue: Double

  public init(red: Double, green: Double, blue: Double) {
    self.red = red
    self.green = green
    self.blue = blue
  }
}

/// The wash behind a Feed page: the story picture's average color, pulled
/// down so white text and every keyword ink keep AA contrast on it.
public enum Ambient {
  /// The Feed's page paper, #161513.
  public static let paper = AmbientTint(red: 22.0 / 255, green: 21.0 / 255, blue: 19.0 / 255)

  /// The brightest channel the wash may reach. The lightest keyword ink
  /// (dark mode) needs 4.5:1 on a gray this bright (AmbientTests proves it
  /// for every ink); a tinted color is darker than that gray.
  public static let maxBrightness = 0.16

  /// The picture's average color, vivid pixels weighing more than gray ones,
  /// from an 8 by 8 copy: a few hundred operations, safe off the main thread.
  public static func average(of image: CGImage) -> AmbientTint? {
    let side = 8
    var pixels = [UInt8](repeating: 0, count: side * side * 4)
    let drawn = pixels.withUnsafeMutableBytes { raw -> Bool in
      guard
        let context = CGContext(
          data: raw.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return false }
      context.interpolationQuality = .medium
      context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
      return true
    }
    guard drawn else { return nil }
    var sum = (r: 0.0, g: 0.0, b: 0.0)
    var weight = 0.0
    for index in 0..<(side * side) {
      let alpha = Double(pixels[index * 4 + 3]) / 255
      if alpha < 0.5 { continue }
      // Premultiplied: divide the alpha out.
      let r = Double(pixels[index * 4]) / 255 / alpha
      let g = Double(pixels[index * 4 + 1]) / 255 / alpha
      let b = Double(pixels[index * 4 + 2]) / 255 / alpha
      let w = 0.15 + (max(r, g, b) - min(r, g, b))
      sum.r += r * w
      sum.g += g * w
      sum.b += b * w
      weight += w
    }
    if weight == 0 { return nil }
    return AmbientTint(red: min(sum.r / weight, 1), green: min(sum.g / weight, 1), blue: min(sum.b / weight, 1))
  }

  /// The tint at the wash's strength: same hue, a little more saturation, and
  /// a brightness no higher than `maxBrightness`.
  public static func wash(for tint: AmbientTint) -> AmbientTint {
    let top = max(tint.red, tint.green, tint.blue)
    let bottom = min(tint.red, tint.green, tint.blue)
    let delta = top - bottom
    var hue = 0.0
    if delta > 0 {
      if top == tint.red {
        hue = ((tint.green - tint.blue) / delta).truncatingRemainder(dividingBy: 6)
      } else if top == tint.green {
        hue = (tint.blue - tint.red) / delta + 2
      } else {
        hue = (tint.red - tint.green) / delta + 4
      }
      hue /= 6
      if hue < 0 { hue += 1 }
    }
    let saturation = top == 0 ? 0 : min(delta / top * 1.1, 1)
    let value = maxBrightness * (0.6 + 0.4 * top)
    let sector = Int(hue * 6) % 6
    let f = hue * 6 - Double(Int(hue * 6))
    let p = value * (1 - saturation)
    let q = value * (1 - f * saturation)
    let t = value * (1 - (1 - f) * saturation)
    switch sector {
    case 0: return AmbientTint(red: value, green: t, blue: p)
    case 1: return AmbientTint(red: q, green: value, blue: p)
    case 2: return AmbientTint(red: p, green: value, blue: t)
    case 3: return AmbientTint(red: p, green: q, blue: value)
    case 4: return AmbientTint(red: t, green: p, blue: value)
    default: return AmbientTint(red: value, green: p, blue: q)
    }
  }

  /// The lightest the light-mode wash may get darker than: a wash this bright
  /// (or brighter) keeps every light-mode topic ink at 4.5:1. The tightest ink
  /// is green (#15803d, 5.02:1 on white).
  public static let minLightLuminance = 0.92

  /// The light-mode wash: white with a little of the picture's color in it. The
  /// picture is taken at its full brightness (a dark picture keeps its hue, not
  /// its darkness), then mixed in as far as `minLightLuminance` allows.
  public static func lightWash(for tint: AmbientTint) -> AmbientTint {
    let top = max(tint.red, tint.green, tint.blue)
    let hue = top > 0 ? AmbientTint(red: tint.red / top, green: tint.green / top, blue: tint.blue / top) : AmbientTint(red: 1, green: 1, blue: 1)
    func mixed(_ strength: Double) -> AmbientTint {
      AmbientTint(
        red: 1 - (1 - hue.red) * strength, green: 1 - (1 - hue.green) * strength,
        blue: 1 - (1 - hue.blue) * strength)
    }
    var strength = 0.16
    while strength > 0, luminance(mixed(strength)) < minLightLuminance { strength -= 0.01 }
    return mixed(max(strength, 0))
  }

  /// WCAG relative luminance of a color.
  public static func luminance(_ tint: AmbientTint) -> Double { luminance(tint.red, tint.green, tint.blue) }

  public static func luminance(_ red: Double, _ green: Double, _ blue: Double) -> Double {
    func linear(_ c: Double) -> Double { c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
  }

  /// WCAG contrast ratio of two luminances.
  public static func contrast(_ a: Double, _ b: Double) -> Double {
    (max(a, b) + 0.05) / (min(a, b) + 0.05)
  }
}

/// The average color of each picture, kept per URL. The reading is cheap, so
/// it runs wherever the caller awaits it, and the 48 pixel copy it reads is
/// the one the story card already loaded.
public final class AmbientTintStore: @unchecked Sendable {
  public static let shared = AmbientTintStore()

  private let kept = OSAllocatedUnfairLock(initialState: [URL: AmbientTint]())
  static let limit = 256

  public init() {}

  /// The tint when it is already known, for the first frame of a page.
  public func cached(_ url: URL) -> AmbientTint? { kept.withLock { $0[url] } }

  /// The tint of the picture at `url`; nil when it does not load or says nothing (blank).
  public func tint(for url: URL, pipeline: ImagePipeline = .shared) async -> AmbientTint? {
    if let hit = cached(url) { return hit }
    guard let picture = await pipeline.load(url, maxPixel: ImagePipeline.backdrop), !picture.isBlank,
      let cg = picture.image.cgImage, let found = Ambient.average(of: cg)
    else { return nil }
    kept.withLock { all in
      if all.count >= Self.limit { all.removeAll() }
      all[url] = found
    }
    return found
  }
}
