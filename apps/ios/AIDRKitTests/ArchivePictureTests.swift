import CoreGraphics
import Testing

@testable import AIDR

/// The lead picture of a week card is most often a link card with its
/// headline printed on it: it shows whole unless the shapes all but agree.
struct ArchivePictureTests {
  let linkCard: CGFloat = 1.91

  @Test func aLinkCardInAHeroCardShowsWhole() {
    #expect(PictureLayers.showsWhole(pictureAspect: linkCard, boxAspect: 1.6, fillsUpTo: ArchiveImageFill.wholeFillsUpTo))
  }

  @Test func aPictureOfTheFramesShapeFillsIt() {
    #expect(!PictureLayers.showsWhole(pictureAspect: 1.6, boxAspect: 1.6, fillsUpTo: ArchiveImageFill.wholeFillsUpTo))
  }

  @Test func rowsStillFillAModestMismatch() {
    #expect(!PictureLayers.showsWhole(pictureAspect: linkCard, boxAspect: 1.6, fillsUpTo: 1.35))
  }
}
