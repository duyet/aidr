import ImageIO
import SwiftUI

/// Story images for the brief, decoded at the size a page needs. A full-screen
/// page never holds a full-size bitmap, and the backdrop is a 48 pixel copy
/// scaled up, which needs no blur filter while the page scrolls (120 Hz).
/// Bytes come through URLCache, so a page seen once opens offline.
actor BriefImageCache {
  static let shared = BriefImageCache()

  /// The longest side, in pixels.
  static let backdrop = 48
  static let card = 1200
  static let poster = 1280

  private let memory: NSCache<NSString, CGImage> = {
    let cache = NSCache<NSString, CGImage>()
    cache.countLimit = 24
    return cache
  }()
  private var loading: [String: Task<CGImage?, Never>] = [:]

  func image(_ url: URL, maxPixel: Int) async -> CGImage? {
    let key = "\(maxPixel)|\(url.absoluteString)"
    if let hit = memory.object(forKey: key as NSString) { return hit }
    if let task = loading[key] { return await task.value }
    let task = Task.detached(priority: .utility) { await Self.fetch(url, maxPixel: maxPixel) }
    loading[key] = task
    let image = await task.value
    loading[key] = nil
    if let image { memory.setObject(image, forKey: key as NSString) }
    return image
  }

  /// Starts loading both sizes of an image the reader is about to reach.
  nonisolated func prefetch(_ url: URL) {
    Task(priority: .utility) {
      _ = await image(url, maxPixel: Self.backdrop)
      _ = await image(url, maxPixel: Self.card)
    }
  }

  private static func fetch(_ url: URL, maxPixel: Int) async -> CGImage? {
    var request = URLRequest(url: url)
    request.cachePolicy = .returnCacheDataElseLoad
    request.timeoutInterval = 20
    guard let (data, response) = try? await URLSession.shared.data(for: request),
      (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true
    else { return nil }
    return downsample(data, maxPixel: maxPixel)
  }

  private static func downsample(_ data: Data, maxPixel: Int) -> CGImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixel,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }
}

/// The first of `urls` that loads, drawn by `content`; `placeholder` until then
/// and when none does.
struct BriefImage<Content: View, Placeholder: View>: View {
  let urls: [URL]
  let maxPixel: Int
  @ViewBuilder let content: (Image) -> Content
  @ViewBuilder let placeholder: () -> Placeholder
  @State private var image: CGImage?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ZStack {
      placeholder()
      if let image { content(Image(decorative: image, scale: 1)).transition(.opacity) }
    }
    .task(id: urls) {
      for url in urls {
        if let loaded = await BriefImageCache.shared.image(url, maxPixel: maxPixel) {
          withAnimation(reduceMotion ? nil : .easeIn(duration: 0.25)) { image = loaded }
          return
        }
      }
    }
  }
}
