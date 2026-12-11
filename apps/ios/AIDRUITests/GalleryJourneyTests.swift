import XCTest

/// The gallery's strip of small pictures. A story with more than one picture
/// shows the strip under the viewer with one copy per picture; a tap on the
/// second copy moves the counter to it and centers that picture. A sideways
/// swipe moves the mark in the strip with it. A single tap on the picture
/// hides the buttons and the strip, and another brings them back. A story
/// with one picture has no counter and no strip.
///
/// Both tests read the bundled fixture (`-AIDR_FIXTURE appstore` with
/// `-aidr.ui.fixtureGallery YES`), not the live feed: the live edition does not
/// always hold a story with several pictures or a video near the top, and its
/// pictures can be slow to load. In the fixture digest row 1 has one picture,
/// row 2 a picture and a video (the bundled clip), row 3 three pictures.
final class GalleryJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor func testStripJumpsBetweenPictures() throws {
    let app = launchFixture()
    let counter = Driver.element(app, "story-gallery-counter")
    let strip = Driver.element(app, "story-gallery-strip")
    let close = app.buttons["story-gallery-close"]

    // One picture: no counter and no strip.
    guard openStory(app, row: 1), openGallery(app, from: 1) else { return }
    XCTAssertFalse(counter.waitForExistence(timeout: 2), "a single picture has no counter")
    XCTAssertFalse(strip.exists, "a single picture has no strip")
    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    Driver.back(app)

    guard openStory(app, row: 3), openGallery(app, from: 3) else { return }
    guard counter.waitForExistence(timeout: 5) else {
      return failWithScreen(app, "gallery-counter", "a story with three pictures shows no counter")
    }
    XCTAssertTrue(strip.exists, "more than one picture shows the strip")
    XCTAssertTrue(counter.label.hasPrefix("1 / "), "counter starts at 1, got: \(counter.label)")
    let total = pictureCount(counter)
    XCTAssertEqual(total, 3, "the fixture story has three pictures")
    let thumbs = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'story-gallery-thumb-'"))
    XCTAssertEqual(thumbs.count, total, "one copy per picture")
    let first = app.buttons["story-gallery-thumb-0"]
    let second = app.buttons["story-gallery-thumb-1"]
    XCTAssertTrue(first.isSelected, "the picture on screen is marked in the strip")
    Thread.sleep(forTimeInterval: 1.5)
    attachShot(app, "story-gallery-strip-en")

    XCTAssertTrue(second.isHittable, "the second copy can be tapped")
    second.tap()
    guard Driver.poll(timeout: 5, { counter.label.hasPrefix("2 / ") }) else {
      return failWithScreen(app, "gallery-strip-jump", "a tap on the second copy did not move the counter: \(counter.label)")
    }
    XCTAssertTrue(Driver.poll(timeout: 3) { second.isSelected && !first.isSelected }, "the mark moved to the second copy")
    guard settles(app, on: 2, of: total, "gallery-strip-jump-settle") else { return }
    attachShot(app, "story-gallery-strip-second-en")

    // A swipe pages on from where the strip left off.
    let next = total >= 3 ? 3 : 1
    if next == 3 { app.swipeLeft() } else { app.swipeRight() }
    guard Driver.poll(timeout: 5, { counter.label.hasPrefix("\(next) / ") }) else {
      return failWithScreen(app, "gallery-swipe", "a swipe did not move the counter: \(counter.label)")
    }
    XCTAssertTrue(
      Driver.poll(timeout: 3) { app.buttons["story-gallery-thumb-\(next - 1)"].isSelected }, "the strip follows a swipe")
    Thread.sleep(forTimeInterval: 1.5)
    attachShot(app, "story-gallery-swipe-en")

    // A single tap anywhere on the picture's page hides the buttons and the strip.
    let shown = counter.label
    let middle = app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45))
    middle.tap()
    guard Driver.poll(timeout: 4, { !close.exists || !close.isHittable }) else {
      return failWithScreen(app, "gallery-chrome-hide", "a single tap did not hide the buttons")
    }
    XCTAssertFalse(strip.exists && strip.isHittable, "the strip hides with the buttons")
    Thread.sleep(forTimeInterval: 0.6)
    attachShot(app, "story-gallery-chrome-hidden-en")
    middle.tap()
    guard Driver.poll(timeout: 4, { close.exists && close.isHittable }) else {
      return failWithScreen(app, "gallery-chrome-show", "a second single tap did not bring the buttons back")
    }
    XCTAssertTrue(strip.exists, "the strip came back with the buttons")
    XCTAssertEqual(counter.label, shown, "a single tap does not page")

    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    XCTAssertTrue(Driver.element(app, "story-screen").exists, "back on the story")
  }

  /// A story with a video shows a play badge on its picture. A tap opens the
  /// viewer on the picture the hero shows (or on the video when the hero is its
  /// poster); paging reaches the video, which plays in its page and stops when
  /// swiped away. Close goes back. In the fixture, digest row 2 is a picture and a video.
  @MainActor func testVideoPlaysInTheViewer() throws {
    let app = launchFixture()
    guard openStory(app, row: 2) else { return }
    let hero = Driver.element(app, "story-hero")
    guard hero.waitForExistence(timeout: 8), Driver.heroHasVideo(app) else {
      return failWithScreen(app, "video-hero", "the fixture's video story shows no video on its picture")
    }
    let opensOnVideo = Driver.heroPlaysVideo(app)
    attachShot(app, "story-video-hero-en")
    hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
    let close = app.buttons["story-gallery-close"]
    guard close.waitForExistence(timeout: 5) else {
      return failWithScreen(app, "video-open", "the viewer did not open from a video story")
    }
    let video = Driver.element(app, "story-gallery-video")
    let play = app.buttons["story-gallery-play"]
    let counter = Driver.element(app, "story-gallery-counter")
    XCTAssertTrue(
      opensOnVideo || counter.waitForExistence(timeout: 3), "a picture and a video share one viewer with a counter")
    if counter.exists {
      XCTAssertTrue(counter.label.hasPrefix("1 / "), "the viewer opens on the hero's page, got: \(counter.label)")
    }
    // Page on to the first video: the pictures and videos are one row of pages.
    var page = 1
    // The pager keeps the next page in the tree, so only what can be tapped is on screen.
    while !video.isHittable, !play.isHittable, counter.exists, page < pictureCount(counter) {
      page += 1
      app.swipeLeft()
      guard Driver.poll(timeout: 5, { counter.label.hasPrefix("\(page) / ") }) else {
        return failWithScreen(app, "video-page", "a swipe did not page: \(counter.label)")
      }
      Thread.sleep(forTimeInterval: 1)
    }
    // Without autoplay a paged-to video waits for its play button.
    if !video.exists, play.isHittable { play.tap() }
    // A file that fails to load offers the browser instead: the bundled clip must play.
    guard video.waitForExistence(timeout: 8) else {
      return failWithScreen(app, "video-load", "the bundled clip did not load")
    }
    attachShot(app, "story-video-player-en")
    if counter.exists {
      let back = page > 1
      if back { app.swipeRight() } else { app.swipeLeft() }
      let other = back ? page - 1 : page + 1
      // A swipe that lands as the player's controls fade in can be taken by them: once more.
      if !Driver.poll(timeout: 3, { counter.label.hasPrefix("\(other) / ") }) {
        if back { app.swipeRight() } else { app.swipeLeft() }
      }
      guard Driver.poll(timeout: 5, { counter.label.hasPrefix("\(other) / ") }) else {
        return failWithScreen(app, "video-swipe", "a swipe on the video did not page: \(counter.label)")
      }
      // The player lives only while its page is on screen. Another video has its own.
      let playing = app.descendants(matching: .any).matching(
        NSPredicate(format: "identifier == 'story-gallery-video' AND label BEGINSWITH %@", "Video \(page) of")
      ).firstMatch
      XCTAssertTrue(Driver.poll(timeout: 3) { !playing.exists }, "the video kept playing after a swipe")
      Thread.sleep(forTimeInterval: 1)
      attachShot(app, "story-video-swiped-en")
      if back { app.swipeLeft() } else { app.swipeRight() }
      XCTAssertTrue(Driver.poll(timeout: 5) { counter.label.hasPrefix("\(page) / ") }, "a swipe back returns to the video")
    }
    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    XCTAssertTrue(Driver.element(app, "story-screen").exists, "back on the story")
  }

  // MARK: Helpers

  /// English, on Today, reading the bundled fixture with its pictures and video.
  @MainActor
  private func launchFixture() -> XCUIApplication {
    let app = Driver.app()
    app.launchArguments += ["-AIDR_FIXTURE", "appstore", "-aidr.ui.fixtureGallery", "YES"]
    app.launch()
    return app
  }

  /// Taps the hero of the open story, which opens the viewer. False (after a
  /// failure) when it does not open.
  @MainActor
  private func openGallery(_ app: XCUIApplication, from row: Int) -> Bool {
    let hero = Driver.element(app, "story-hero")
    guard hero.waitForExistence(timeout: 8) else {
      failWithScreen(app, "gallery-hero", "story \(row) shows no picture")
      return false
    }
    // The top of the picture sits under the navigation bar.
    hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
    guard app.buttons["story-gallery-close"].waitForExistence(timeout: 5) else {
      failWithScreen(app, "gallery-open", "the gallery did not open from story \(row)")
      return false
    }
    return true
  }

  /// "3" from "1 / 3".
  @MainActor
  private func pictureCount(_ counter: XCUIElement) -> Int {
    Int(counter.label.split(separator: "/").last?.trimmingCharacters(in: .whitespaces) ?? "") ?? 0
  }

  /// Picture `page` of `total` ends up centered: a page change that stops
  /// between two pictures fails here.
  @MainActor
  private func settles(_ app: XCUIApplication, on page: Int, of total: Int, _ name: String) -> Bool {
    let label = "Picture \(page) of \(total)"
    let picture = app.images.matching(NSPredicate(format: "identifier == 'story-gallery-image' AND label == %@", label)).firstMatch
    let middle = app.windows.firstMatch.frame.midX
    if Driver.poll(timeout: 4, { picture.exists && abs(picture.frame.midX - middle) < 2 }) { return true }
    failWithScreen(app, name, "\(label) did not settle in the middle: \(picture.exists ? "\(picture.frame)" : "missing")")
    return false
  }

  /// Taps digest row `row` on Today, which opens the story page. False (after
  /// a failure) when it does not.
  @MainActor
  private func openStory(_ app: XCUIApplication, row rank: Int) -> Bool {
    let row = Driver.row(app, rank)
    if !row.waitForExistence(timeout: 10) { Driver.openTab(app, "Today") }
    guard row.waitForExistence(timeout: 30) else {
      failWithScreen(app, "gallery-today", "digest row \(rank) never appeared")
      return false
    }
    Driver.tap(app, row)
    guard Driver.element(app, "story-screen").waitForExistence(timeout: 15) else {
      failWithScreen(app, "gallery-story-open", "tapping digest row \(rank) did not open a story")
      return false
    }
    return true
  }
}
