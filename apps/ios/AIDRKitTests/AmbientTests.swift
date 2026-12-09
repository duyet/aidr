import AIDRKit
import Testing
import UIKit

struct AmbientTests {
  private func solid(_ color: UIColor) -> CGImage {
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 16, height: 16))
    return renderer.image { context in
      color.setFill()
      context.fill(CGRect(x: 0, y: 0, width: 16, height: 16))
    }.cgImage!
  }

  @Test func theAverageOfASolidPictureIsItsColor() throws {
    let tint = try #require(Ambient.average(of: solid(UIColor(red: 0.8, green: 0.1, blue: 0.2, alpha: 1))))
    #expect(abs(tint.red - 0.8) < 0.03)
    #expect(abs(tint.green - 0.1) < 0.03)
    #expect(abs(tint.blue - 0.2) < 0.03)
  }

  /// The wash is for atmosphere, never at the cost of the words on it: white
  /// text and every dark-mode keyword ink keep AA contrast on the brightest,
  /// most colorful pictures there are.
  @Test func theWashKeepsTextReadableOnAnyPicture() {
    let pictures = [
      AmbientTint(red: 1, green: 1, blue: 1), AmbientTint(red: 0, green: 0, blue: 0),
      AmbientTint(red: 1, green: 0, blue: 0), AmbientTint(red: 0, green: 1, blue: 0),
      AmbientTint(red: 0, green: 0, blue: 1), AmbientTint(red: 1, green: 1, blue: 0),
      AmbientTint(red: 0.5, green: 0.5, blue: 0.5), AmbientTint(red: 0.9, green: 0.7, blue: 0.1),
    ]
    let inks = Topic.palette.map { ink -> Double in
      let value = UInt32(ink.dark.dropFirst(), radix: 16) ?? 0
      return Ambient.luminance(
        Double((value >> 16) & 255) / 255, Double((value >> 8) & 255) / 255, Double(value & 255) / 255)
    }
    for picture in pictures {
      let wash = Ambient.wash(for: picture)
      let luminance = Ambient.luminance(wash)
      #expect(max(wash.red, wash.green, wash.blue) <= Ambient.maxBrightness + 1e-9)
      #expect(Ambient.contrast(1, luminance) >= 4.5, "white text on \(picture)")
      for ink in inks { #expect(Ambient.contrast(ink, luminance) >= 4.5, "an ink on \(picture)") }
    }
  }

  @Test func theWashKeepsThePicturesHue() {
    let red = Ambient.wash(for: AmbientTint(red: 0.9, green: 0.1, blue: 0.1))
    #expect(red.red > red.green && red.red > red.blue)
    let blue = Ambient.wash(for: AmbientTint(red: 0.1, green: 0.2, blue: 0.9))
    #expect(blue.blue > blue.red && blue.blue > blue.green)
  }

  @Test func aTransparentPictureSaysNothing() {
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8))
    let clear = renderer.image { _ in }.cgImage!
    #expect(Ambient.average(of: clear) == nil)
  }
}
