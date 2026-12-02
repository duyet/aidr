import Foundation
import Testing
import UIKit

@testable import AIDRKit

/// "Share as image" opens the way the reader left it, and never on a
/// background it cannot draw.
struct ShareCardMemoryTests {
  /// A memory on a throwaway defaults suite and folder.
  func memory() -> ShareCardMemory {
    let directory = FileManager.default.temporaryDirectory.appending(path: "share-\(UUID().uuidString)")
    return ShareCardMemory(defaults: UserDefaults(suiteName: UUID().uuidString)!, directory: directory)
  }

  func jpeg(width: Int, height: Int) -> Data {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let image = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { context in
      UIColor.systemOrange.setFill()
      context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    }
    return image.jpegData(compressionQuality: 0.9)!
  }

  @Test func everyBackgroundSurvivesACodableRoundTrip() throws {
    let all: [ShareCardBackground] = [.blur, .custom, .photo("dusk"), .gradient(3), .solid(5)]
    for background in all {
      var style = ShareCardStyle()
      style.background = background
      style.aspect = .story
      style.padding = 31
      style.cornerRadius = 9
      style.shadow = 0.75
      let data = try JSONEncoder().encode(style)
      #expect(try JSONDecoder().decode(ShareCardStyle.self, from: data) == style, "\(background)")
    }
  }

  @Test func theNextOpenRestoresEveryControl() {
    let memory = memory()
    var style = ShareCardStyle()
    style.background = .photo("aurora")
    style.aspect = .square
    style.padding = 40
    style.cornerRadius = 4
    style.shadow = 0
    style.headlineScale = 1.3
    style.summaryScale = 0.9
    memory.save(style)
    #expect(memory.restore(hasStoryImage: true) == style)
    #expect(memory.restore(hasStoryImage: false) == style, "a photo needs no story image")
  }

  @Test func aFirstUseOpensOnTheDefault() {
    #expect(memory().restore(hasStoryImage: true) == ShareCardStyle())
  }

  @Test func savedBlurFallsBackToTheFirstPhotoWhenTheStoryHasNoImage() {
    let memory = memory()
    var style = ShareCardStyle()
    style.background = .blur
    style.padding = 10
    memory.save(style)
    #expect(memory.restore(hasStoryImage: true).background == .blur)
    let without = memory.restore(hasStoryImage: false)
    #expect(without.background == .photo(ShareCardPalette.photos[0].id))
    #expect(without.padding == 10, "only the background changes")
    #expect(memory.restore(hasStoryImage: false) != style)
  }

  @Test func aMissingCustomFileFallsBackToTheFirstPhoto() throws {
    let memory = memory()
    var style = ShareCardStyle()
    style.background = .custom
    memory.save(style)
    #expect(memory.restore(hasStoryImage: true).background == .photo("fog"), "no file yet")
    try memory.saveCustom(jpeg(width: 400, height: 300))
    #expect(memory.restore(hasStoryImage: true).background == .custom)
    memory.removeCustom()
    #expect(memory.restore(hasStoryImage: true).background == .photo("fog"), "file gone")
  }

  @Test func resetForgetsTheStyleAndThePhoto() throws {
    let memory = memory()
    var style = ShareCardStyle()
    style.background = .solid(2)
    memory.save(style)
    try memory.saveCustom(jpeg(width: 200, height: 200))
    memory.reset()
    #expect(memory.restore(hasStoryImage: true) == ShareCardStyle())
    #expect(!memory.hasCustom)
  }

  @Test func anUnknownPhotoOrCorruptDataDoesNotBreakRestore() {
    let memory = memory()
    var style = ShareCardStyle()
    style.background = .photo("no-such-photo")
    memory.save(style)
    #expect(memory.restore(hasStoryImage: true).background == .photo("fog"))

    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    defaults.set(Data("not json".utf8), forKey: ShareCardMemory.defaultsKey)
    let broken = ShareCardMemory(defaults: defaults, directory: memory.customURL.deletingLastPathComponent())
    #expect(broken.restore(hasStoryImage: true) == ShareCardStyle())
  }

  @Test func oldSavedStyleMissingAKeyKeepsTheRest() throws {
    let json = Data(#"{"aspect":"story","padding":12}"#.utf8)
    let style = try JSONDecoder().decode(ShareCardStyle.self, from: json)
    #expect(style.aspect == .story && style.padding == 12)
    #expect(style.background == ShareCardStyle().background && style.shadow == ShareCardStyle().shadow)
    #expect(style.headlineScale == 1 && style.summaryScale == 1, "a style saved before text sizes keeps the default size")
  }

  @Test func aTextSizeOutsideItsSliderIsClamped() {
    var style = ShareCardStyle()
    style.headlineScale = 9
    style.summaryScale = 0
    let out = style.resolved(hasStoryImage: true, hasCustom: false)
    #expect(out.headlineScale == ShareCardStyle.textScaleRange.upperBound)
    #expect(out.summaryScale == ShareCardStyle.textScaleRange.lowerBound)
  }

  @Test func aBigPhotoIsSavedAtOneThousandSixHundredPixelsAndLeftOutOfBackup() throws {
    let memory = memory()
    try memory.saveCustom(jpeg(width: 4000, height: 3000))
    let saved = try #require(memory.customImage())
    let longSide = max(saved.size.width * saved.scale, saved.size.height * saved.scale)
    #expect(longSide == 1600)
    let values = try memory.customURL.resourceValues(forKeys: [.isExcludedFromBackupKey])
    #expect(values.isExcludedFromBackup == true)
    #expect(memory.customURL.path.hasSuffix("share/custom.jpg") || memory.customURL.lastPathComponent == "custom.jpg")
  }

  @Test func aSmallPhotoIsNotEnlarged() throws {
    let memory = memory()
    try memory.saveCustom(jpeg(width: 640, height: 480))
    let saved = try #require(memory.customImage())
    #expect(max(saved.size.width * saved.scale, saved.size.height * saved.scale) == 640)
  }

  @Test func aReplacementOverwritesAndNonImageDataIsRejected() throws {
    let memory = memory()
    try memory.saveCustom(jpeg(width: 800, height: 600))
    try memory.saveCustom(jpeg(width: 300, height: 900))
    let saved = try #require(memory.customImage())
    #expect(saved.size.height * saved.scale == 900)
    #expect(throws: ShareCardMemory.Failure.unreadable) { try memory.saveCustom(Data("nope".utf8)) }
    #expect(memory.hasCustom, "a failed pick leaves the old photo")
  }
}
