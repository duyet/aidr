import AIDRKit
import CoreGraphics
import Testing

struct BriefVideoLayoutTests {
  static let reel: CGFloat = 9.0 / 16.0

  @Test func aTallPhoneFillsTheHeightWithinTheCropCap() {
    // 402 x 874 is an iPhone 17 Pro page. Filling the height would crop 20%.
    let page = CGSize(width: 402, height: 874)
    let frame = BriefVideoLayout.frame(in: page, aspect: Self.reel)
    #expect(frame.width > page.width)
    let cropPerSide = (frame.width - page.width) / 2 / frame.width
    #expect(cropPerSide <= BriefVideoLayout.maxCropPerSide + 0.0001)
    #expect(abs(frame.width / frame.height - Self.reel) < 0.0001)
    #expect(frame.height < page.height, "the backdrop shows above and below")
  }

  @Test func aPageNearNineBySixteenFillsItWhole() {
    let page = CGSize(width: 405, height: 720)
    #expect(BriefVideoLayout.frame(in: page, aspect: Self.reel) == page)
  }

  @Test func aWidePageLeavesSidesForTheBackdrop() {
    let page = CGSize(width: 500, height: 800)
    let frame = BriefVideoLayout.frame(in: page, aspect: Self.reel)
    #expect(frame.height == 800)
    #expect(frame.width == 450)
  }

  @Test func anEmptyPageHasNoFrame() {
    #expect(BriefVideoLayout.frame(in: .zero, aspect: Self.reel) == .zero)
  }

  @Test func playerPageNamesTheVideoAndTheBridge() throws {
    let html = try #require(BriefPlayerHTML.document(videoId: "duG9v3qmwlc"))
    #expect(html.contains("videoId:'duG9v3qmwlc'"))
    #expect(html.contains("playlist:'duG9v3qmwlc'"))
    #expect(html.contains("mute:1"))
    #expect(html.contains("playsinline:1"))
    #expect(html.contains("webkit.messageHandlers.player"))
    #expect(html.contains("window.ctl"))
  }

  @Test func anIdThatIsNotAYouTubeIdNeverReachesTheMarkup() {
    #expect(BriefPlayerHTML.document(videoId: "x'});alert(1);//") == nil)
    #expect(BriefPlayerHTML.document(videoId: "short") == nil)
  }

  @Test func aShortTriesItsOwnFrameBeforeTheBarredOne() {
    let short = BriefVideo(id: "duG9v3qmwlc", isShort: true)
    #expect(short.posterURLs.map(\.lastPathComponent) == ["oar2.jpg", "hqdefault.jpg"])
    let long = BriefVideo(id: "awZlqVfdbuc", isShort: false)
    #expect(long.posterURLs.map(\.lastPathComponent) == ["hqdefault.jpg"])
  }
}
