import AIDRKit
import CoreGraphics
import Testing

struct BriefVideoLayoutTests {
  static let reel: CGFloat = 9.0 / 16.0

  /// The reel prints its captions to the edges: a tall phone shows its whole width.
  @Test func aTallPhoneShowsTheWholeWidth() {
    let page = CGSize(width: 402, height: 874)
    let frame = BriefVideoLayout.frame(in: page, aspect: Self.reel)
    #expect(abs(frame.width - page.width) < 0.0001)
    #expect(abs(frame.width / frame.height - Self.reel) < 0.0001)
    #expect(frame.height < page.height, "the backdrop shows above and below")
  }

  /// The title band never lies over the reel, whose ticker runs along its foot.
  @Test func theVideoSitsBetweenTheStatusBarAndTheTitleBand() {
    let page = CGSize(width: 402, height: 874)
    let rect = BriefVideoLayout.stage(in: page, top: 74, bottom: 260, aspect: Self.reel)
    #expect(rect.minY >= 74)
    #expect(rect.maxY <= page.height - 260 + 0.0001)
    #expect(rect.minX >= 0 && rect.maxX <= page.width)
    #expect(abs(rect.midX - page.width / 2) < 0.0001)
    #expect(abs(rect.width / rect.height - Self.reel) < 0.0001)
  }

  @Test func noRoomLeavesNoFrame() {
    let rect = BriefVideoLayout.stage(in: CGSize(width: 402, height: 300), top: 100, bottom: 250, aspect: Self.reel)
    #expect(rect.size == .zero)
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
