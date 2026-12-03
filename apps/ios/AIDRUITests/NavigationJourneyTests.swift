import XCTest

/// Two ways into a story that no other journey takes: a card of the Trending
/// strip, and a tap on a notification. Both read the bundled fixture, so the
/// strip and the story are there whatever the live site holds.
final class NavigationJourneyTests: XCTestCase {
  /// The first story of `appstore.json`.
  private static let fixtureStoryID = "f1a00001c0ffee01"

  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testTrendingCardOpensItsStory() {
    let app = launch(extra: ["-aidr.ui.fixtureTrending", "YES"])
    let card = Driver.element(app, "trending-row-1")
    guard card.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "trending", "the Trending strip never appeared on Today")
    }
    attachShot(app, "trending-strip-en")
    let title = card.label
    Driver.tap(app, card)
    guard Driver.element(app, "story-headline").waitForExistence(timeout: 30) else {
      return failWithScreen(app, "trending-story", "the Trending card did not open a story")
    }
    let headline = Driver.onScreen(app, "story-headline")?.label ?? ""
    XCTAssertFalse(headline.isEmpty, "the story opened with no headline on screen")
    let opening = headline.lowercased().split(separator: " ").prefix(3).joined(separator: " ")
    XCTAssertTrue(
      title.lowercased().contains(opening), "the card said \"\(title)\" but the story is \"\(headline)\"")
    attachShot(app, "trending-story-en")
  }

  @MainActor
  func testNotificationTapOpensItsStory() {
    let app = launch(extra: ["-aidr.ui.notifyStory", Self.fixtureStoryID, "-aidr.ui.notifyDelay", "3"])
    let close = app.buttons["Close"].firstMatch
    guard close.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "notify-story", "the notification tap did not open a story sheet")
    }
    XCTAssertTrue(Driver.element(app, "story-headline").waitForExistence(timeout: 30), "the story sheet has no headline")
    attachShot(app, "notification-story-en")
    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !close.exists }, "Close did not dismiss the story")
  }

  @MainActor
  private func launch(extra: [String]) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments =
      [
        "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
        "-AIDR_FIXTURE", "appstore",
        "-aidr.ui.prefs", "{}",
        "-aidr.ui.tab", "today",
      ] + extra
    app.launch()
    return app
  }
}
