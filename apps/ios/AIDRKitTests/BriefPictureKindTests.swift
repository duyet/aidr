@testable import AIDRKit
import Foundation
import Testing

struct BriefPictureKindTests {
  @Test func aLargePhotoRunsFullBleed() {
    #expect(BriefPictureKind.of(aspect: 1.5, pixelWidth: 1200) == .photo)
    #expect(BriefPictureKind.of(aspect: 0.75, pixelWidth: 900) == .photo)
  }

  /// A page must not change layout once it is on screen, so a small picture
  /// (it would blur filling the screen) is a card, even when its shape fits.
  @Test func aSmallPictureIsACard() {
    #expect(BriefPictureKind.of(aspect: 1.5, pixelWidth: 899) == .card)
  }

  /// A link card (1.91:1) or a tall screenshot would be cropped into giant text.
  @Test func aLinkCardOrAScreenshotIsACard() {
    #expect(BriefPictureKind.of(aspect: 1.91, pixelWidth: 1200) == .card)
    #expect(BriefPictureKind.of(aspect: 0.5, pixelWidth: 1200) == .card)
  }

  @Test func theShapeBoundsAreInclusive() {
    #expect(BriefPictureKind.of(aspect: 0.6, pixelWidth: 1000) == .photo)
    #expect(BriefPictureKind.of(aspect: 1.6, pixelWidth: 1000) == .photo)
  }

  /// The card takes the picture's own shape between 1.91:1 and 4:5, so a link
  /// card has no bands and nothing towers over the text.
  @Test func theCardKeepsThePicturesShapeWithinBounds() {
    #expect(BriefPictureKind.cardAspect(for: 1.5) == 1.5)
    #expect(BriefPictureKind.cardAspect(for: 3) == 1.91)
    #expect(BriefPictureKind.cardAspect(for: 0.4) == 0.8)
    #expect(BriefPictureKind.cardAspect(for: 0) > 0)
    #expect(BriefPictureKind.cardAspect(for: .nan) > 0)
  }

  private func story(category: String?, itemId: String? = "abcdef0123456789") -> BriefStory {
    let row = DigestRow(
      rank: 1, text: "x", topic: nil, topicColor: nil, tags: [], thumbnail: nil, itemId: itemId,
      extraCount: 0, category: category)
    return BriefStory(
      day: nil, row: row, position: 1, total: 1, imageURL: URL(string: "https://www.example.com/a.jpg"),
      host: "theverge.com", publishedAt: Date(timeIntervalSince1970: 1_000_000))
  }

  /// The source goes by its own name ("The Verge"), and the line carries its mark.
  @Test func theMetaLineIsCategorySourceAndAge() {
    let now = Date(timeIntervalSince1970: 1_000_000 + 22 * 3600)
    #expect(story(category: "Regulation").meta(lang: .en, now: now) == "Regulation · The Verge · 22h")
    #expect(story(category: nil).meta(lang: .en, now: now) == "The Verge · 22h")
    let parts = story(category: "Regulation").metaParts(lang: .en, now: now)
    #expect(parts.source?.asset == "mark-theverge")
    #expect(parts.topicColor == Topic.color(forCategory: "Regulation"))
  }

  @Test func theImageCreditNamesThePicturesHost() {
    #expect(story(category: nil).imageHost == "example.com")
  }

  @Test func theShareLinkIsTheStoryPermalink() throws {
    let url = try #require(story(category: nil).shareURL(lang: .vi))
    #expect(url.absoluteString.hasPrefix("https://aidr.today/abcdef01?lang=vi"))
    #expect(story(category: nil, itemId: nil).shareURL(lang: .en) == nil)
  }
}
