import CoreGraphics
import ImageIO
import UIKit
import os

/// A decoded story picture, already shrunk for the screen.
public struct PipelineImage: @unchecked Sendable {
  public let image: UIImage
  /// Width over height of the picture as the publisher made it.
  public let aspect: CGFloat
  /// A near-black or near-white flat picture, such as a dark link card whose
  /// text is a few pixels. It says nothing, so a placeholder is better.
  public let isBlank: Bool

  /// Bytes of the decoded bitmap, for the memory cache's budget.
  var cost: Int { Int(image.size.width * image.size.height * image.scale * image.scale) * 4 }
}

/// Downloads story pictures, shrinks them with ImageIO and keeps them in
/// memory. Decoding runs off the main thread, so a fast scroll never waits on
/// a JPEG. The URLCache keeps the bytes on disk. These are third-party hosts:
/// no X-AIDR-Client header goes with them, only API calls carry it.
public final class ImagePipeline: @unchecked Sendable {
  public static let shared = ImagePipeline()

  private final class Entry {
    let value: PipelineImage
    init(_ value: PipelineImage) { self.value = value }
  }

  /// The longest side, in pixels, of each size a screen asks for.
  public static let row = 288
  public static let backdrop = 48
  public static let card = 1200
  public static let poster = 1280

  private let cache = NSCache<NSString, Entry>()
  private let session: URLSession
  private let loading = OSAllocatedUnfairLock(initialState: [String: Task<PipelineImage?, Never>]())

  public init(session: URLSession = .shared) {
    self.session = session
    // Rows are tens of kilobytes and a brief page is megabytes, so the limit is bytes, not a count.
    cache.totalCostLimit = 96 * 1024 * 1024
  }

  private func key(_ url: URL, _ maxPixel: Int) -> NSString {
    "\(maxPixel)|\(url.absoluteString)" as NSString
  }

  /// A picture already decoded at this size, for the first frame of a row.
  public func cached(_ url: URL, maxPixel: Int) -> PipelineImage? {
    cache.object(forKey: key(url, maxPixel))?.value
  }

  /// The picture at `url`, no larger than `maxPixel` on its long side. Nil on any
  /// failure. A second caller for the same picture and size awaits the first.
  public func load(_ url: URL, maxPixel: Int) async -> PipelineImage? {
    if let hit = cached(url, maxPixel: maxPixel) { return hit }
    let id = key(url, maxPixel) as String
    let task = loading.withLock { (all: inout [String: Task<PipelineImage?, Never>]) -> Task<PipelineImage?, Never> in
      if let running = all[id] { return running }
      let created = Task { [self] in
        let image = await download(url, maxPixel: maxPixel)
        loading.withLock { $0[id] = nil }
        return image
      }
      all[id] = created
      return created
    }
    return await task.value
  }

  /// The byte caches under the pipeline: the session's and the process-wide one.
  private var urlCaches: [URLCache] {
    var caches: [URLCache] = []
    for candidate in [session.configuration.urlCache, URLCache.shared] {
      if let candidate, !caches.contains(where: { $0 === candidate }) { caches.append(candidate) }
    }
    return caches
  }

  /// Bytes the URLCache keeps on disk for pictures, for Settings.
  public var diskBytes: Int { urlCaches.reduce(0) { $0 + $1.currentDiskUsage } }

  /// Empties the decoded pictures in memory and the URLCache bytes under them,
  /// so every picture downloads again. A load already running still finishes.
  public func clearCaches() {
    cache.removeAllObjects()
    for urlCache in urlCaches { urlCache.removeAllCachedResponses() }
  }

  /// Starts loading a picture the reader is about to reach.
  public func prefetch(_ url: URL, maxPixel: Int) {
    Task(priority: .utility) { _ = await load(url, maxPixel: maxPixel) }
  }

  private func download(_ url: URL, maxPixel: Int) async -> PipelineImage? {
    var request = URLRequest(url: url)
    request.cachePolicy = .returnCacheDataElseLoad
    request.timeoutInterval = 20
    // The site's own /api/thumb names the app like every API call; publisher hosts never get it.
    if url.host() == APIClient.production.host(), url.path().hasPrefix("/api/") {
      let identity = ClientIdentity()
      request.setValue(identity.header, forHTTPHeaderField: ClientIdentity.headerName)
      request.setValue(identity.userAgent, forHTTPHeaderField: "User-Agent")
    }
    guard let (data, response) = try? await session.data(for: request) else { return nil }
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) { return nil }
    let decoded = await Task.detached(priority: .userInitiated) {
      Self.decode(data, maxPixel: maxPixel)
    }.value
    guard let decoded else { return nil }
    cache.setObject(Entry(decoded), forKey: key(url, maxPixel), cost: decoded.cost)
    return decoded
  }

  /// Shrinks `data` to `maxPixel` with ImageIO, so the full bitmap is never built.
  public static func decode(_ data: Data, maxPixel: Int) -> PipelineImage? {
    let sourceOptions: [CFString: Any] = [kCGImageSourceShouldCache: false]
    guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions as CFDictionary) else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixel,
    ]
    guard let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
      cg.width > 0, cg.height > 0
    else { return nil }
    return PipelineImage(
      image: UIImage(cgImage: cg, scale: 1, orientation: .up),
      aspect: CGFloat(cg.width) / CGFloat(cg.height),
      isBlank: isBlank(cg))
  }

  /// Mean and spread of the luminance over a 16 by 16 sample. Flat and
  /// near-black, or flat and near-white, is blank.
  public static func isBlank(_ image: CGImage) -> Bool {
    let side = 16
    var pixels = [UInt8](repeating: 0, count: side * side * 4)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
      guard
        let context = CGContext(
          data: buffer.baseAddress, width: side, height: side, bitsPerComponent: 8,
          bytesPerRow: side * 4, space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return false }
      context.interpolationQuality = .medium
      context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
      return true
    }
    guard drawn else { return false }
    var lumas: [Double] = []
    lumas.reserveCapacity(side * side)
    for i in stride(from: 0, to: pixels.count, by: 4) {
      let r = Double(pixels[i]), g = Double(pixels[i + 1]), b = Double(pixels[i + 2])
      lumas.append((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255)
    }
    let mean = lumas.reduce(0, +) / Double(lumas.count)
    let variance = lumas.reduce(0) { $0 + ($1 - mean) * ($1 - mean) } / Double(lumas.count)
    let spread = variance.squareRoot()
    return (mean < 0.07 && spread < 0.05) || (mean > 0.97 && spread < 0.02)
  }
}
