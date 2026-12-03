import XCTest

/// The gallery's strip of small pictures. A story with more than one picture
/// shows the strip under the viewer with one copy per picture; a tap on the
/// second copy moves the counter and the picture to it. A single tap on the
/// picture hides the buttons and the strip, and another brings them back. A
/// story with one picture has no counter and no strip.
final class GalleryJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor func testStripJumpsBetweenPictures() throws {
    let app = Driver.app()
    app.launchArguments += ["-aidr.ui.tab", "today"]
    app.launch()
    try openFirstStory(app)

    let hero = Driver.element(app, "story-hero")
    let counter = Driver.element(app, "story-gallery-counter")
    let strip = Driver.element(app, "story-gallery-strip")
    let close = app.buttons["story-gallery-close"]
    // Live stories: page along until one has more than one picture.
    for story in 0..<8 {
      if story > 0 {
        app.swipeLeft()
        Thread.sleep(forTimeInterval: 1)
      }
      guard hero.waitForExistence(timeout: 8) else { continue }
      // The top of the picture sits under the navigation bar.
      hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
      guard close.waitForExistence(timeout: 5) else {
        return failWithScreen(app, "gallery-open", "the gallery did not open from story \(story + 1)")
      }
      if counter.waitForExistence(timeout: 2) {
        try checkStrip(app, counter: counter, strip: strip, close: close)
        return
      }
      XCTAssertFalse(strip.exists, "a single picture has no strip")
      if story == 0 { attachShot(app, "story-gallery-single-en") }
      close.tap()
      XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    }
    throw XCTSkip("no story with more than one picture in the first eight")
  }

  @MainActor
  private func checkStrip(_ app: XCUIApplication, counter: XCUIElement, strip: XCUIElement, close: XCUIElement) throws {
    XCTAssertTrue(strip.exists, "more than one picture shows the strip")
    XCTAssertTrue(counter.label.hasPrefix("1 / "), "counter starts at 1, got: \(counter.label)")
    let total = Int(counter.label.split(separator: "/").last?.trimmingCharacters(in: .whitespaces) ?? "") ?? 0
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
    Thread.sleep(forTimeInterval: 1.2)
    attachShot(app, "story-gallery-strip-second-en")

    // A single tap anywhere on the picture's page hides the buttons and the strip.
    let middle = app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45))
    middle.tap()
    guard Driver.poll(timeout: 4, { !close.exists || !close.isHittable }) else {
      return failWithScreen(app, "gallery-chrome-hide", "a single tap did not hide the buttons")
    }
    XCTAssertTrue(counter.label.hasPrefix("2 / ") || !counter.exists, "a single tap does not page")
    Thread.sleep(forTimeInterval: 0.6)
    attachShot(app, "story-gallery-chrome-hidden-en")
    middle.tap()
    guard Driver.poll(timeout: 4, { close.exists && close.isHittable }) else {
      return failWithScreen(app, "gallery-chrome-show", "a second single tap did not bring the buttons back")
    }
    XCTAssertTrue(strip.exists, "the strip came back with the buttons")

    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    XCTAssertTrue(Driver.element(app, "story-screen").exists, "back on the story")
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
