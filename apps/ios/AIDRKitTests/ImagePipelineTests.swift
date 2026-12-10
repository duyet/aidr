import AIDRKit
import Testing
import UIKit

struct ImagePipelineTests {
  private func png(width: Int, height: Int, draw: (CGContext, CGSize) -> Void) -> Data {
    let format = UIGraphicsImageRendererFormat.default()
    format.scale = 1
    let size = CGSize(width: width, height: height)
    return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
      draw(context.cgContext, size)
    }
  }

  @Test func decodingShrinksToTheLongSideAndKeepsTheAspect() throws {
    let data = png(width: 2000, height: 1000) { context, size in
      let colors = [UIColor.red, .green, .blue, .orange]
      for (i, color) in colors.enumerated() {
        context.setFillColor(color.cgColor)
        context.fill(CGRect(x: size.width / 4 * CGFloat(i), y: 0, width: size.width / 4, height: size.height))
      }
    }
    let decoded = try #require(ImagePipeline.decode(data, maxPixel: 500))
    #expect(decoded.image.cgImage?.width == 500)
    #expect(abs(decoded.aspect - 2) < 0.01)
    #expect(!decoded.isBlank)
  }

  @Test func aDarkCardWithTinyTextIsBlank() throws {
    let data = png(width: 1200, height: 630) { context, size in
      context.setFillColor(UIColor(white: 0.03, alpha: 1).cgColor)
      context.fill(CGRect(origin: .zero, size: size))
      context.setFillColor(UIColor(white: 0.35, alpha: 1).cgColor)
      context.fill(CGRect(x: 40, y: 40, width: 90, height: 6))
    }
    #expect(try #require(ImagePipeline.decode(data, maxPixel: 300)).isBlank)
  }

  @Test func aFlatWhiteImageIsBlankButALightPhotoIsNot() throws {
    let white = png(width: 400, height: 300) { context, size in
      context.setFillColor(UIColor.white.cgColor)
      context.fill(CGRect(origin: .zero, size: size))
    }
    #expect(try #require(ImagePipeline.decode(white, maxPixel: 200)).isBlank)
    let stripes = png(width: 400, height: 300) { context, size in
      for i in 0..<10 {
        context.setFillColor(UIColor(white: i % 2 == 0 ? 0.95 : 0.55, alpha: 1).cgColor)
        context.fill(CGRect(x: 0, y: size.height / 10 * CGFloat(i), width: size.width, height: size.height / 10))
      }
    }
    #expect(!(try #require(ImagePipeline.decode(stripes, maxPixel: 200)).isBlank))
  }

  @Test func clearingEmptiesTheMemoryCacheAndTheURLCache() async throws {
    let data = png(width: 40, height: 40) { context, size in
      context.setFillColor(UIColor.orange.cgColor)
      context.fill(CGRect(origin: .zero, size: size))
    }
    let server = StubServer { _ in Reply(headers: ["Content-Type": "image/png"], body: data) }
    let urlCache = URLCache(memoryCapacity: 1_000_000, diskCapacity: 1_000_000)
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [StubURLProtocol.self]
    config.urlCache = urlCache
    let pipeline = ImagePipeline(session: URLSession(configuration: config))
    let url = server.base.appending(path: "a.png")
    let request = URLRequest(url: url)
    let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!
    urlCache.storeCachedResponse(CachedURLResponse(response: response, data: data), for: request)

    _ = try #require(await pipeline.load(url, maxPixel: 40))
    #expect(pipeline.cached(url, maxPixel: 40) != nil)
    #expect(urlCache.cachedResponse(for: request) != nil)

    pipeline.clearCaches()

    #expect(pipeline.cached(url, maxPixel: 40) == nil)
    #expect(urlCache.cachedResponse(for: request) == nil)
    #expect(urlCache.currentMemoryUsage == 0)
  }

  @Test func aPictureOverTheCapIsDroppedWhetherOrNotTheServerSaysHowBigItIs() async throws {
    let big = Data(count: ImagePipeline.maxDownloadBytes + 1)
    let server = StubServer { request in
      request.url?.lastPathComponent == "announced.png"
        ? Reply(headers: ["Content-Length": String(big.count)], body: big) : Reply(body: big)
    }
    let pipeline = ImagePipeline(session: server.session)
    #expect(await pipeline.load(server.base.appending(path: "announced.png"), maxPixel: 100) == nil)
    #expect(await pipeline.load(server.base.appending(path: "streamed.png"), maxPixel: 100) == nil)
    #expect(server.requests.count == 2)
  }

  /// A network hands a body over in many pieces. Read that way, a picture must
  /// decode to the same pixels as its whole body, and one over the cap must still be dropped.
  @Test func aBodyInManyChunksDecodesToTheSamePixelsAndTheCapStillHolds() async throws {
    // Noise from a fixed seed, so the PNG does not compress below a few pieces.
    var seed: UInt32 = 7
    var pixels = [UInt8](repeating: 255, count: 400 * 300 * 4)
    for i in pixels.indices where i % 4 != 3 {
      seed = seed &* 1_664_525 &+ 1_013_904_223
      pixels[i] = UInt8(truncatingIfNeeded: seed >> 24)
    }
    let provider = try #require(CGDataProvider(data: Data(pixels) as CFData))
    let noise = try #require(
      CGImage(
        width: 400, height: 300, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 400 * 4,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
        provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
    let data = try #require(UIImage(cgImage: noise).pngData())
    let big = Data(count: ImagePipeline.maxDownloadBytes + 1)
    let server = StubServer { request in
      request.url?.lastPathComponent == "big.png" ? Reply(body: big, chunk: 64 * 1024) : Reply(body: data, chunk: 16 * 1024)
    }
    let pipeline = ImagePipeline(session: server.session)
    let loaded = try #require(await pipeline.load(server.base.appending(path: "a.png"), maxPixel: 300))
    let whole = try #require(ImagePipeline.decode(data, maxPixel: 300))
    #expect(data.count > 16 * 1024 * 4, "the body must arrive in several pieces")
    #expect(loaded.image.cgImage?.dataProvider?.data as Data? == whole.image.cgImage?.dataProvider?.data as Data?)
    #expect(loaded.aspect == whole.aspect)
    #expect(await pipeline.load(server.base.appending(path: "big.png"), maxPixel: 100) == nil)
  }

  @Test func aFailedPictureIsNotAskedForAgainSoonButClearingForgetsIt() async throws {
    let server = StubServer { _ in Reply(status: 404) }
    let pipeline = ImagePipeline(session: server.session)
    let url = server.base.appending(path: "gone.png")
    #expect(await pipeline.load(url, maxPixel: 100) == nil)
    #expect(await pipeline.load(url, maxPixel: 200) == nil)
    #expect(server.requests.count == 1, "a dead URL costs one request, not one per appearance")
    pipeline.clearCaches()
    #expect(await pipeline.load(url, maxPixel: 100) == nil)
    #expect(server.requests.count == 2)
  }

  @Test func garbageIsNotAnImage() {
    #expect(ImagePipeline.decode(Data("not an image".utf8), maxPixel: 200) == nil)
  }
}
