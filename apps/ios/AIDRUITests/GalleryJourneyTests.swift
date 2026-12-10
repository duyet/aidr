import XCTest

/// The gallery's strip of small pictures. A story with more than one picture
/// shows the strip under the viewer with one copy per picture; a tap on the
/// second copy moves the counter to it and centers that picture. A sideways
/// swipe moves the mark in the strip with it. A single tap on the picture
/// hides the buttons and the strip, and another brings them back. A story
/// with one picture has no counter and no strip.
final class GalleryJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor func testStripJumpsBetweenPictures() throws {
    let app = Driver.app()
    app.launchArguments += ["-aidr.ui.tab", "today"]
    app.launch()
    try openFirstStory(app)
    guard try openGalleryWithSeveralPictures(app) else {
      throw XCTSkip("no story with more than one picture in the first eight")
    }
    let counter = Driver.element(app, "story-gallery-counter")
    let strip = Driver.element(app, "story-gallery-strip")
    let close = app.buttons["story-gallery-close"]

    XCTAssertTrue(strip.exists, "more than one picture shows the strip")
    XCTAssertTrue(counter.label.hasPrefix("1 / "), "counter starts at 1, got: \(counter.label)")
    let total = pictureCount(counter)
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
  /// swiped away. Close goes back. The live feed does not always hold one near the top.
  @MainActor func testVideoPlaysInTheViewer() throws {
    let app = Driver.app()
    app.launch()
    try openFirstStory(app)
    let hero = Driver.element(app, "story-hero")
    var found = false
    for story in 0..<9 where !found {
      if story > 0 {
        app.swipeLeft()
        Thread.sleep(forTimeInterval: 1)
      }
      found = hero.waitForExistence(timeout: 8) && Driver.heroHasVideo(app)
    }
    let opensOnVideo = Driver.heroPlaysVideo(app)
    guard found else { throw XCTSkip("no playable video in the first nine stories") }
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
    // A file that fails to load offers the browser instead.
    guard video.waitForExistence(timeout: 8) else { throw XCTSkip("the video did not load") }
    attachShot(app, "story-video-player-en")
    if counter.exists {
      let back = page > 1
      if back { app.swipeRight() } else { app.swipeLeft() }
      let other = back ? page - 1 : page + 1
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

  /// Pages along the stories from the open one until a gallery has a
  /// counter, so more than one picture. False when none of eight has. A
  /// single-picture gallery on the way must show no strip. Stories with a
  /// video are passed over: this walk is about pictures.
  @MainActor
  private func openGalleryWithSeveralPictures(_ app: XCUIApplication) throws -> Bool {
    let hero = Driver.element(app, "story-hero")
    let counter = Driver.element(app, "story-gallery-counter")
    let strip = Driver.element(app, "story-gallery-strip")
    let close = app.buttons["story-gallery-close"]
    for story in 0..<8 {
      if story > 0 {
        app.swipeLeft()
        Thread.sleep(forTimeInterval: 1)
      }
      guard hero.waitForExistence(timeout: 8), !Driver.heroHasVideo(app) else { continue }
      // The top of the picture sits under the navigation bar.
      hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
      guard close.waitForExistence(timeout: 5) else {
        failWithScreen(app, "gallery-open", "the gallery did not open from story \(story + 1)")
        return false
      }
      if counter.waitForExistence(timeout: 2) { return true }
      XCTAssertFalse(strip.exists, "a single picture has no strip")
      close.tap()
      XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    }
    return false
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

  /// Taps the first digest row on Today, which opens the story page.
  @MainActor
  private func openFirstStory(_ app: XCUIApplication) throws {
    let row = Driver.row(app, 1)
    if !row.waitForExistence(timeout: 10) { Driver.openTab(app, "Today") }
    guard row.waitForExistence(timeout: 45) else {
      failWithScreen(app, "gallery-today", "digest row 1 never appeared")
      return
    }
    row.tap()
    if !Driver.element(app, "story-screen").waitForExistence(timeout: 15) {
      failWithScreen(app, "gallery-story-open", "tapping digest row 1 did not open a story")
    }
  }
}
