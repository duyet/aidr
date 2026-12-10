import AIDRKit
import UIKit
import XCTest
import os

/// A picture the size of a publisher's hero (about 1.4 MB, a PNG of noise, so
/// it does not compress) loaded through ImagePipeline from a stub server:
/// download, cap check and ImageIO shrink, the work behind every card, hero
/// and poster. The median goes to the perf history as
/// `perf.pictureload.clock_time_monotonic` and has a budget in
/// scripts/perf-budgets.json (apps/ios/perf/README.md).
final class PictureLoadBenchmarkTests: XCTestCase {
  /// 600 by 600 RGBA noise from a fixed seed: the same bytes on every run.
  private static func noisePNG(side: Int = 600) -> Data {
    var seed: UInt32 = 0x9E37_79B9
    var pixels = [UInt8](repeating: 0, count: side * side * 4)
    for i in pixels.indices {
      seed = seed &* 1_664_525 &+ 1_013_904_223
      pixels[i] = i % 4 == 3 ? 255 : UInt8(truncatingIfNeeded: seed >> 24)
    }
    let provider = CGDataProvider(data: Data(pixels) as CFData)!
    let image = CGImage(
      width: side, height: side, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: side * 4,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
      provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
    return UIImage(cgImage: image).pngData()!
  }

  /// One load through a new pipeline, so its memory cache never answers.
  /// The width of what decoded, or nil.
  private static func load(_ session: URLSession, _ url: URL) -> Int? {
    let done = DispatchSemaphore(value: 0)
    let width = OSAllocatedUnfairLock<Int?>(initialState: nil)
    Task.detached {
      let picture = await ImagePipeline(session: session).load(url, maxPixel: ImagePipeline.card)
      let decoded = picture?.image.cgImage?.width
      width.withLock { $0 = decoded }
      done.signal()
    }
    done.wait()
    return width.withLock { $0 }
  }

  func testPictureLoad() throws {
    let body = Self.noisePNG()
    XCTAssertGreaterThan(body.count, 1_000_000, "the benchmark needs a picture the size of a publisher's hero")
    let server = StubServer { _ in Reply(headers: ["Content-Type": "image/png"], body: body) }
    let session = server.session
    let url = server.base.appending(path: "hero.png")
    XCTAssertEqual(Self.load(session, url), 600, "the whole body arrived and decoded")

    let options = XCTMeasureOptions()
    options.iterationCount = 10
    measure(metrics: [XCTClockMetric()], options: options) {
      _ = Self.load(session, url)
    }
  }
}
