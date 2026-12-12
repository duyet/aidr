import XCTest

final class GalleryJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor func testStripJumpsBetweenPictures() throws {
    let app = launchFixture()
    let counter = Driver.element(app, "story-gallery-counter")
    let strip = Driver.element(app, "story-gallery-strip")
    let close = app.buttons["story-gallery-close"]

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

    let next = total >= 3 ? 3 : 1
    if next == 3 { app.swipeLeft() } else { app.swipeRight() }
    guard Driver.poll(timeout: 5, { counter.label.hasPrefix("\(next) / ") }) else {
      return failWithScreen(app, "gallery-swipe", "a swipe did not move the counter: \(counter.label)")
    }
    XCTAssertTrue(
      Driver.poll(timeout: 3) { app.buttons["story-gallery-thumb-\(next - 1)"].isSelected }, "the strip follows a swipe")
    Thread.sleep(forTimeInterval: 1.5)
    attachShot(app, "story-gallery-swipe-en")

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
    var page = 1
    while !video.isHittable, !play.isHittable, counter.exists, page < pictureCount(counter) {
      page += 1
      app.swipeLeft()
      guard Driver.poll(timeout: 5, { counter.label.hasPrefix("\(page) / ") }) else {
        return failWithScreen(app, "video-page", "a swipe did not page: \(counter.label)")
      }
      Thread.sleep(forTimeInterval: 1)
    }
    if !video.exists, play.isHittable { play.tap() }
    guard video.waitForExistence(timeout: 8) else {
      return failWithScreen(app, "video-load", "the bundled clip did not load")
    }
    attachShot(app, "story-video-player-en")
    if counter.exists {
      let back = page > 1
      if back { app.swipeRight() } else { app.swipeLeft() }
      let other = back ? page - 1 : page + 1
      if !Driver.poll(timeout: 3, { counter.label.hasPrefix("\(other) / ") }) {
        if back { app.swipeRight() } else { app.swipeLeft() }
      }
      guard Driver.poll(timeout: 5, { counter.label.hasPrefix("\(other) / ") }) else {
        return failWithScreen(app, "video-swipe", "a swipe on the video did not page: \(counter.label)")
      }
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

  @MainActor
  private func launchFixture() -> XCUIApplication {
    let app = Driver.app()
    app.launchArguments += ["-AIDR_FIXTURE", "appstore", "-aidr.ui.fixtureGallery", "YES"]
    app.launch()
    return app
  }

  @MainActor
  private func openGallery(_ app: XCUIApplication, from row: Int) -> Bool {
    let hero = Driver.element(app, "story-hero")
    guard hero.waitForExistence(timeout: 8) else {
      failWithScreen(app, "gallery-hero", "story \(row) shows no picture")
      return false
    }
    hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
    guard app.buttons["story-gallery-close"].waitForExistence(timeout: 5) else {
      failWithScreen(app, "gallery-open", "the gallery did not open from story \(row)")
      return false
    }
    return true
  }

  @MainActor
  private func pictureCount(_ counter: XCUIElement) -> Int {
    Int(counter.label.split(separator: "/").last?.trimmingCharacters(in: .whitespaces) ?? "") ?? 0
  }

  @MainActor
  private func settles(_ app: XCUIApplication, on page: Int, of total: Int, _ name: String) -> Bool {
    let label = "Picture \(page) of \(total)"
    let picture = app.images.matching(NSPredicate(format: "identifier == 'story-gallery-image' AND label == %@", label)).firstMatch
    let middle = app.windows.firstMatch.frame.midX
    if Driver.poll(timeout: 4, { picture.exists && abs(picture.frame.midX - middle) < 2 }) { return true }
    failWithScreen(app, name, "\(label) did not settle in the middle: \(picture.exists ? "\(picture.frame)" : "missing")")
    return false
  }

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
