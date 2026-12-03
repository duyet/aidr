import AIDRKit
import SwiftUI
import Testing
import UIKit

/// The share image: 3x pixels for every aspect, a real PNG, and a background
/// that changes what is drawn.
@MainActor
struct ShareCardTests {
  func content(image: UIImage? = nil, summary: String = "A short AI;DR summary of $11B in funding.") -> ShareCardContent {
    ShareCardContent(
      topic: "AGENTS", topicColor: Topic.color(forCategory: "Agents"), dateLine: "27 THG 11, 2026",
      headline: "Anthropic raises $11B for Claude", tags: ["anthropic", "claude"], summary: summary, image: image)
  }

  func solidImage() -> UIImage {
    UIGraphicsImageRenderer(size: CGSize(width: 120, height: 75)).image { context in
      UIColor.systemTeal.setFill()
      context.fill(CGRect(x: 0, y: 0, width: 120, height: 75))
    }
  }

  @Test func everyAspectRendersAtThreeTimesItsSize() throws {
    let expected: [ShareCardAspect: CGSize] = [
      .portrait: CGSize(width: 1080, height: 1350),
      .square: CGSize(width: 1080, height: 1080),
      .story: CGSize(width: 1080, height: 1920),
    ]
    for aspect in ShareCardAspect.allCases {
      var style = ShareCardStyle()
      style.aspect = aspect
      let image = try #require(ShareCardRenderer.render(content(), style: style), "\(aspect) did not render")
      #expect(CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale) == expected[aspect])
      #expect(aspect.pixelSize == expected[aspect])
    }
  }

  @Test func theOutputIsAPNG() throws {
    let image = try #require(ShareCardRenderer.render(content(), style: ShareCardStyle()))
    let png = try #require(image.pngData())
    #expect(png.prefix(8) == Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
  }

  @Test func theBackgroundChangesThePixels() throws {
    var yellow = ShareCardStyle()
    yellow.background = .gradient(0)
    var ink = ShareCardStyle()
    ink.background = .solid(1)
    let a = try #require(ShareCardRenderer.render(content(), style: yellow)?.pngData())
    let b = try #require(ShareCardRenderer.render(content(), style: ink)?.pngData())
    #expect(a != b)
  }

  @Test func theBlurBackgroundUsesTheStoryImage() throws {
    var style = ShareCardStyle()
    style.background = .blur
    let withImage = try #require(ShareCardRenderer.render(content(image: solidImage()), style: style)?.pngData())
    let without = try #require(ShareCardRenderer.render(content(), style: style)?.pngData())
    #expect(withImage != without, "blur must draw the image, and fall back to a gradient without one")
  }

  @Test func aStoryWithoutASummaryStillRenders() throws {
    #expect(ShareCardRenderer.render(content(summary: ""), style: ShareCardStyle()) != nil)
  }

  @Test func swatchesOfferSixGradientsAndSixSolids() {
    #expect(ShareCardPalette.gradients.count == 6)
    #expect(ShareCardPalette.solids.count == 6)
    #expect(ShareCardPalette.gradients[0].hex.first == "#f5c518", "the first gradient is the AI;DR yellow")
    #expect(ShareCardPalette.backgrounds(withBlur: true).first == .blur)
    #expect(ShareCardPalette.backgrounds(withBlur: false).count == 22, "ten photos, six gradients, six solids")
    #expect(ShareCardPalette.backgrounds(withBlur: false).first == .photo("fog"), "photos lead the row")
    #expect(ShareCardPalette.backgrounds(withBlur: true, withCustom: true).count == 24)
    let ids = ShareCardPalette.backgrounds(withBlur: true).map(ShareCardPalette.identifier)
    #expect(Set(ids).count == ids.count)
  }

  @Test func everyPhotoHasABilingualNameAndAnAsset() {
    #expect(ShareCardPalette.photos.count == 10)
    for photo in ShareCardPalette.photos {
      #expect(!photo.en.isEmpty && !photo.vi.isEmpty && photo.en != photo.vi, "\(photo.id)")
      #expect(UIImage(named: photo.asset) != nil, "\(photo.asset) is not in the asset catalog")
      let name = ShareCardPalette.name(.photo(photo.id), lang: .vi)
      #expect(name.hasSuffix(photo.vi))
    }
  }

  @Test func aPhotoBackgroundDrawsThePhoto() throws {
    var fog = ShareCardStyle()
    fog.background = .photo("fog")
    var aurora = ShareCardStyle()
    aurora.background = .photo("aurora")
    let a = try #require(ShareCardRenderer.render(content(), style: fog)?.pngData())
    let b = try #require(ShareCardRenderer.render(content(), style: aurora)?.pngData())
    #expect(a != b)
  }

  @Test func theCustomBackgroundDrawsTheReadersPhoto() throws {
    var style = ShareCardStyle()
    style.background = .custom
    var withPhoto = content()
    withPhoto.custom = solidImage()
    let a = try #require(ShareCardRenderer.render(withPhoto, style: style)?.pngData())
    let b = try #require(ShareCardRenderer.render(content(), style: style)?.pngData())
    #expect(a != b)
  }

  @Test func defaultsSitInsideTheirSliders() {
    let style = ShareCardStyle()
    #expect(ShareCardStyle.paddingRange.contains(style.padding))
    #expect(ShareCardStyle.radiusRange.contains(style.cornerRadius))
    #expect(ShareCardStyle.shadowRange.contains(style.shadow))
    #expect(ShareCardStyle.textScaleRange.contains(style.headlineScale))
    #expect(ShareCardStyle.textScaleRange.contains(style.summaryScale))
    #expect(style.aspect == .portrait)
  }

  /// The card is drawn light in every appearance, so a dark-mode share looks
  /// the same as a light-mode one.
  @Test func aDarkAppearanceDrawsTheSameCard() throws {
    let style = ShareCardStyle()
    func render(_ scheme: ColorScheme) -> Data? {
      let renderer = ImageRenderer(content: ShareCardView(content: content(), style: style).environment(\.colorScheme, scheme))
      renderer.scale = ShareCardAspect.renderScale
      renderer.proposedSize = ProposedViewSize(style.aspect.size)
      renderer.isOpaque = true
      return renderer.uiImage?.pngData()
    }
    let light = try #require(render(.light))
    let dark = try #require(render(.dark))
    #expect(light == dark)
  }

  @Test func theTextSizesChangeThePixels() throws {
    var big = ShareCardStyle()
    big.headlineScale = ShareCardStyle.textScaleRange.upperBound
    var bigText = ShareCardStyle()
    bigText.summaryScale = ShareCardStyle.textScaleRange.upperBound
    let base = try #require(ShareCardRenderer.render(content(), style: ShareCardStyle())?.pngData())
    #expect(try #require(ShareCardRenderer.render(content(), style: big)?.pngData()) != base)
    #expect(try #require(ShareCardRenderer.render(content(), style: bigText)?.pngData()) != base)
  }
}
