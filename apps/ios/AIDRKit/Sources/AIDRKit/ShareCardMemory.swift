import Foundation
import ImageIO
import UIKit

/// What "Share as image" remembers between uses: the last style (background,
/// aspect, padding, corner, shadow) in UserDefaults, and the reader's own
/// background photo as a file under Application Support/AIDR/share/custom.jpg,
/// excluded from backup. Both locations can be replaced for tests.
/// UserDefaults is thread-safe, so the struct is safe to hand to a background task.
public struct ShareCardMemory: @unchecked Sendable {
  public static let defaultsKey = "aidr.share.style"
  /// The long side of a saved custom photo, in pixels.
  public static let customMaxPixel = 1600

  public enum Failure: Error, Equatable {
    case unreadable
    case encodingFailed
  }

  private let defaults: UserDefaults
  private let directory: URL

  public static let live = ShareCardMemory()

  public static var defaultDirectory: URL {
    URL.applicationSupportDirectory.appending(path: "AIDR/share", directoryHint: .isDirectory)
  }

  public init(defaults: UserDefaults = .standard, directory: URL = ShareCardMemory.defaultDirectory) {
    self.defaults = defaults
    self.directory = directory
  }

  public var customURL: URL { directory.appending(path: "custom.jpg", directoryHint: .notDirectory) }

  // MARK: Style

  public func save(_ style: ShareCardStyle) {
    guard let data = try? JSONEncoder().encode(style) else { return }
    defaults.set(data, forKey: Self.defaultsKey)
  }

  /// The saved style, or the default on a first use or unreadable data, made
  /// drawable for this story (see `ShareCardStyle.resolved`).
  public func restore(hasStoryImage: Bool) -> ShareCardStyle {
    let saved =
      defaults.data(forKey: Self.defaultsKey).flatMap { try? JSONDecoder().decode(ShareCardStyle.self, from: $0) }
      ?? ShareCardStyle()
    return saved.resolved(hasStoryImage: hasStoryImage, hasCustom: hasCustom)
  }

  // MARK: Custom photo

  public var hasCustom: Bool { FileManager.default.fileExists(atPath: customURL.path) }

  public func customImage() -> UIImage? {
    UIImage(contentsOfFile: customURL.path)
  }

  /// Downscales a picked photo to `customMaxPixel` on its long side (never
  /// up), applies its orientation, and saves it as the JPEG that replaces any
  /// earlier one.
  public func saveCustom(_ data: Data) throws {
    let jpeg = try Self.downscaledJPEG(data, maxPixel: Self.customMaxPixel)
    var folder = directory
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var excluded = URLResourceValues()
    excluded.isExcludedFromBackup = true
    try? folder.setResourceValues(excluded)
    var file = customURL
    try jpeg.write(to: file, options: .atomic)
    try file.setResourceValues(excluded)
  }

  /// Forgets the saved style and the custom photo (the UI journey starts clean).
  public func reset() {
    defaults.removeObject(forKey: Self.defaultsKey)
    removeCustom()
  }

  public func removeCustom() {
    try? FileManager.default.removeItem(at: customURL)
  }

  static func downscaledJPEG(_ data: Data, maxPixel: Int) throws -> Data {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int
    else { throw Failure.unreadable }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: min(max(width, height), maxPixel),
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw Failure.unreadable
    }
    guard let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.85) else { throw Failure.encodingFailed }
    return jpeg
  }
}
