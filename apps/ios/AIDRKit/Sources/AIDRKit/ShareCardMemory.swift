import Foundation
import ImageIO
import UIKit

public struct ShareCardMemory: @unchecked Sendable {
  public static let defaultsKey = "aidr.share.style"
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
