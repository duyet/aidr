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
  /// The story page's hero. The viewer and its strip paint from this copy first.
  public static let hero = 1400
  public static let poster = 1280

  private let cache = NSCache<NSString, Entry>()
  private let session: URLSession
  private let loading = OSAllocatedUnfairLock(initialState: [String: Task<PipelineImage?, Never>]())
  /// When each picture that failed for a reason of its own last did.
  private let failures = OSAllocatedUnfairLock(initialState: [String: Date]())

  /// The largest picture body taken, in bytes. A publisher's 30 MB GIF is not a story picture.
  public static let maxDownloadBytes = 8 * 1024 * 1024
  /// How long a failed picture is not asked for again.
  static let failureMemory: TimeInterval = 10 * 60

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
  /// `constrainedAccess` false keeps the load off Low Data Mode, for pictures
  /// nobody is looking at yet.
  public func load(_ url: URL, maxPixel: Int, constrainedAccess: Bool = true) async -> PipelineImage? {
    if let hit = cached(url, maxPixel: maxPixel) { return hit }
    if recentlyFailed(url) { return nil }
    // A load that may not use Low Data Mode can come back empty where a later one succeeds, so they do not share.
    let id = (key(url, maxPixel) as String) + (constrainedAccess ? "" : "|unconstrained")
    let task = loading.withLock { (all: inout [String: Task<PipelineImage?, Never>]) -> Task<PipelineImage?, Never> in
      if let running = all[id] { return running }
      let created = Task { [self] in
        let image = await download(url, maxPixel: maxPixel, constrainedAccess: constrainedAccess)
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
    failures.withLock { $0.removeAll() }
    for urlCache in urlCaches { urlCache.removeAllCachedResponses() }
  }

  /// Starts loading a picture the reader is about to reach. It stays off
  /// Low Data Mode: the reader may never get there.
  public func prefetch(_ url: URL, maxPixel: Int) {
    Task(priority: .utility) { _ = await load(url, maxPixel: maxPixel, constrainedAccess: false) }
  }

  private func recentlyFailed(_ url: URL) -> Bool {
    failures.withLock { all in
      guard let at = all[url.absoluteString] else { return false }
      if Date().timeIntervalSince(at) < Self.failureMemory { return true }
      all[url.absoluteString] = nil
      return false
    }
  }

  private func remember(failure url: URL) {
    failures.withLock { all in
      let now = Date()
      if all.count >= 256 { all = all.filter { now.timeIntervalSince($0.value) < Self.failureMemory } }
      all[url.absoluteString] = now
    }
  }

  /// Errors that say the picture is gone or too slow. A lost connection, Low
  /// Data Mode or a cancelled load says nothing about the picture.
  static func isPictureFailure(_ error: Error) -> Bool {
    guard let error = error as? URLError else { return false }
    switch error.code {
    case .timedOut, .cannotFindHost, .cannotConnectToHost, .badServerResponse, .badURL, .unsupportedURL: return true
    default: return false
    }
  }

  private func download(_ url: URL, maxPixel: Int, constrainedAccess: Bool) async -> PipelineImage? {
    var request = URLRequest(url: url)
    request.cachePolicy = .returnCacheDataElseLoad
    request.timeoutInterval = 20
    request.allowsConstrainedNetworkAccess = constrainedAccess
    // The site's own /api/thumb names the app like every API call; publisher hosts never get it.
    if url.host() == APIClient.production.host(), url.path().hasPrefix("/api/") {
      let identity = ClientIdentity()
      request.setValue(identity.header, forHTTPHeaderField: ClientIdentity.headerName)
      request.setValue(identity.userAgent, forHTTPHeaderField: "User-Agent")
    }
    let loaded: Body
    do {
      loaded = try await body(for: request)
    } catch {
      if error is TooLarge || Self.isPictureFailure(error) { remember(failure: url) }
      return nil
    }
    let data = loaded.data
    if let http = loaded.response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
      remember(failure: url)
      return nil
    }
    if !loaded.cached { store(data, loaded.response, for: request) }
    let decoded = await Task.detached(priority: .userInitiated) {
      Self.decode(data, maxPixel: maxPixel)
    }.value
    guard let decoded else {
      remember(failure: url)
      return nil
    }
    cache.setObject(Entry(decoded), forKey: key(url, maxPixel), cost: decoded.cost)
    return decoded
  }

  private struct TooLarge: Error {}

  /// A picture body and whether it came from the URLCache.
  private struct Body {
    var data: Data
    var response: URLResponse
    var cached: Bool
  }

  /// The body: a URLCache hit is used as it is, one read. A miss is read as it
  /// arrives, so a picture over the cap is dropped, not buffered. (The async
  /// data(for:delegate:) does not hand the delegate its data, so it cannot stop early.)
  private func body(for request: URLRequest) async throws -> Body {
    let cap = Self.maxDownloadBytes
    if let hit = session.configuration.urlCache?.cachedResponse(for: request),
      let http = hit.response as? HTTPURLResponse, http.statusCode == 200, hit.data.count <= cap
    {
      return Body(data: hit.data, response: hit.response, cached: true)
    }
    let (data, response) = try await CappedDownload.run(request, in: session, cap: cap)
    return Body(data: data, response: response, cached: false)
  }

  /// One download that takes the body in the chunks the network delivers and
  /// cancels once it passes `cap`. `session.bytes` hands a body over one byte
  /// per await, which cost more CPU than decoding the picture.
  private final class CappedDownload: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private struct State {
      var data = Data()
      var tooLarge = false
      var continuation: CheckedContinuation<(Data, URLResponse), Error>?
    }

    private let cap: Int
    private let state = OSAllocatedUnfairLock(initialState: State())

    private init(cap: Int) { self.cap = cap }

    static func run(_ request: URLRequest, in session: URLSession, cap: Int) async throws -> (Data, URLResponse) {
      let download = CappedDownload(cap: cap)
      let task = session.dataTask(with: request)
      task.delegate = download
      return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { continuation in
          download.state.withLock { $0.continuation = continuation }
          task.resume()
        }
      } onCancel: {
        task.cancel()
      }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
      let announced = dataTask.response?.expectedContentLength ?? -1
      let cap = cap
      let over = state.withLock { state -> Bool in
        if state.tooLarge { return false }
        if state.data.isEmpty, announced > 0 {
          if announced > Int64(cap) {
            state.tooLarge = true
            return true
          }
          state.data.reserveCapacity(Int(announced))
        }
        state.data.append(data)
        state.tooLarge = state.data.count > cap
        return state.tooLarge
      }
      if over { dataTask.cancel() }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
      let (continuation, data, tooLarge) = state.withLock { state in
        defer { state.continuation = nil }
        return (state.continuation, state.data, state.tooLarge)
      }
      if tooLarge {
        continuation?.resume(throwing: TooLarge())
      } else if let error {
        continuation?.resume(throwing: error)
      } else if let response = task.response {
        continuation?.resume(returning: (data, response))
      } else {
        continuation?.resume(throwing: URLError(.badServerResponse))
      }
    }
  }

  /// A response the system did not cache (no lifetime or validator to cache it by) is put in the
  /// URLCache here, because the offline paint depends on it. One the system cached is left alone.
  private func store(_ data: Data, _ response: URLResponse, for request: URLRequest) {
    guard let urlCache = session.configuration.urlCache, let http = response as? HTTPURLResponse,
      http.statusCode == 200,
      !(http.value(forHTTPHeaderField: "Cache-Control")?.lowercased().contains("no-store") ?? false),
      !["Cache-Control", "Expires", "ETag", "Last-Modified"].contains(where: { http.value(forHTTPHeaderField: $0) != nil })
    else { return }
    urlCache.storeCachedResponse(CachedURLResponse(response: response, data: data), for: request)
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
