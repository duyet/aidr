import AIDRKit
import CoreGraphics
import Foundation
import Testing

struct BriefSwatchTests {
  /// A 12 by 12 picture of nine 4 by 4 blocks, row by row from the top.
  func picture(_ blocks: [BriefSwatch.RGB]) throws -> CGImage {
    var bytes = [UInt8](repeating: 255, count: 12 * 12 * 4)
    for y in 0..<12 {
      for x in 0..<12 {
        let color = blocks[(y / 4) * 3 + x / 4]
        let i = (y * 12 + x) * 4
        bytes[i] = UInt8((color.r * 255).rounded())
        bytes[i + 1] = UInt8((color.g * 255).rounded())
        bytes[i + 2] = UInt8((color.b * 255).rounded())
      }
    }
    let provider = try #require(CGDataProvider(data: Data(bytes) as CFData))
    return try #require(
      CGImage(
        width: 12, height: 12, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 48,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
        provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
  }

  static let red = BriefSwatch.RGB(r: 0.9, g: 0.1, b: 0.1)
  static let blue = BriefSwatch.RGB(r: 0.1, g: 0.2, b: 0.9)
  static let gray = BriefSwatch.RGB(r: 0.5, g: 0.5, b: 0.5)

  @Test func theGridReadsEachCellRowByRowFromTheTop() throws {
    var blocks = Array(repeating: Self.gray, count: 9)
    blocks[0] = Self.red
    blocks[8] = Self.blue
    let grid = BriefSwatch.grid(of: try picture(blocks))
    #expect(grid.count == 9)
    #expect(abs(grid[0].r - 0.9) < 0.03 && abs(grid[0].b - 0.1) < 0.03, "top left is red")
    #expect(abs(grid[8].b - 0.9) < 0.03 && abs(grid[8].r - 0.1) < 0.03, "bottom right is blue")
    #expect(abs(grid[4].r - 0.5) < 0.03)
  }

  @Test func aGrayPictureTakesTheTopicColorInsteadOfAHueReadFromGray() {
    let gray = Array(repeating: Self.gray, count: 9)
    let topic = Topic.color(forCategory: "Models")
    #expect(BriefSwatch.cells(sample: gray, tint: topic) == BriefSwatch.cells(sample: nil, tint: topic))
    #expect(BriefSwatch.cells(sample: nil, tint: topic).allSatisfy { $0.isColorful })
  }

  @Test func aColorfulCellKeepsItsOwnHueAndStaysVivid() {
    var sample = Array(repeating: Self.gray, count: 9)
    sample[0] = BriefSwatch.RGB(r: 0.6, g: 0.5, b: 0.5)
    let cells = BriefSwatch.cells(sample: sample, tint: Topic.color(forCategory: "Models"))
    #expect(cells[0].r > cells[0].b, "a reddish cell stays reddish under a blue topic")
    #expect(cells[0].r - cells[0].g >= 0.3, "lifted so a faint wash of it still reads")
    #expect(cells[1].b > cells[1].r, "the gray cell takes the blue topic")
  }

  @Test func aTopicWithNoHueFallsBackToTheBrandYellowNotRed() {
    let cells = BriefSwatch.cells(sample: nil, tint: Topic.neutral)
    #expect(cells.allSatisfy { $0.r > $0.b }, "yellow family")
    #expect(BriefSwatch.cells(sample: nil, tint: nil).count == 9)
  }
}
