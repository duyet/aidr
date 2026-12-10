import XCTest

/// Ways into a story that no other journey takes: a Trending row of the
/// ranked list, a trending story under Search's tags, and a tap on a notification. Both read the bundled fixture, so the
/// strip and the story are there whatever the live site holds.
final class NavigationJourneyTests: XCTestCase {
  /// The first story of `appstore.json`.
  private static let fixtureStoryID = "f1a00001c0ffee01"

  override func setUp() { continueAfterFailure = false }

  /// With a trending story in the fixture, the ranked list marks its row "Trending",
  /// and that row opens the story.
  @MainActor
  func testTrendingRowOpensItsStory() {
    let app = launch(extra: ["-aidr.ui.fixtureTrending", "YES"])
    guard Driver.waitForDigest(app, timeout: 45) else {
      return failWithScreen(app, "trending", "Today never showed the digest")
    }
    Driver.openTopicSheet(app)
    let ranked = Driver.element(app, "today-mode-ranked")
    XCTAssertTrue(ranked.waitForExistence(timeout: 5), "Show: all stories")
    ranked.tap()
    // A row's children merge into one element, so the badge reads as "Trending" in its label.
    let card = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH 'ranked-row-' AND label CONTAINS 'Trending'")).firstMatch
    guard card.waitForExistence(timeout: 30) else {
      return failWithScreen(app, "trending", "no ranked row carried the Trending badge")
    }
    attachShot(app, "trending-row-en")
    let title = card.label
    Driver.tap(app, card)
    guard Driver.element(app, "story-headline").waitForExistence(timeout: 30) else {
      return failWithScreen(app, "trending-story", "the Trending row did not open a story")
    }
    let headline = Driver.onScreen(app, "story-headline")?.label ?? ""
    XCTAssertFalse(headline.isEmpty, "the story opened with no headline on screen")
    let opening = headline.lowercased().split(separator: " ").prefix(3).joined(separator: " ")
    XCTAssertTrue(
      title.lowercased().contains(opening), "the row said \"\(title)\" but the story is \"\(headline)\"")
    attachShot(app, "trending-story-en")
  }

  /// Before anything is typed, Search lists today's trending stories under the
  /// trending tags (the fixture's first three), with their pictures, and a row opens its story.
  @MainActor
  func testSearchListsTodaysTrendingStories() {
    let app = launch(extra: ["-aidr.ui.fixtureTrending", "YES"], tab: "search")
    let landing = Driver.element(app, "search-landing")
    guard landing.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "search-trending", "Search never showed its landing page")
    }
    let first = Driver.element(app, "search-trending-row-1")
    guard first.waitForExistence(timeout: 30) else {
      return failWithScreen(app, "search-trending", "no trending story under the tags")
    }
    XCTAssertTrue(Driver.element(app, "search-trending-row-3").exists, "the fixture names three trending stories")
    XCTAssertFalse(Driver.element(app, "search-trending-row-4").exists, "and no more")
    attachShot(app, "search-trending-en")
    let title = first.label
    Driver.tap(app, first)
    guard Driver.element(app, "story-headline").waitForExistence(timeout: 30) else {
      return failWithScreen(app, "search-trending-story", "the trending row did not open a story")
    }
    let headline = Driver.onScreen(app, "story-headline")?.label ?? ""
    let opening = headline.lowercased().split(separator: " ").prefix(3).joined(separator: " ")
    XCTAssertTrue(title.lowercased().contains(opening), "the row said \"\(title)\" but the story is \"\(headline)\"")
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

  /// A tap on a notification with Settings open closes the sheet, shows the story, and
  /// leaves Settings openable and closable afterwards.
  @MainActor
  func testNotificationTapWithSettingsOpen() {
    let app = launch(extra: ["-aidr.ui.settings", "YES", "-aidr.ui.notifyStory", Self.fixtureStoryID, "-aidr.ui.notifyDelay", "10"])
    XCTAssertTrue(Driver.element(app, "settings-done").waitForExistence(timeout: 45), "Settings did not open at launch")
    let close = app.buttons["Close"].firstMatch
    guard close.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "notify-settings", "the notification tap did not replace the open Settings sheet with the story")
    }
    XCTAssertTrue(Driver.element(app, "story-headline").waitForExistence(timeout: 30), "the story sheet has no headline")
    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !close.exists }, "Close did not dismiss the story")
    let gear = app.buttons["settings-button"].firstMatch
    XCTAssertTrue(gear.waitForExistence(timeout: 10), "Today's Settings button")
    gear.tap()
    let done = app.buttons["settings-done"].firstMatch
    XCTAssertTrue(done.waitForExistence(timeout: 10), "Settings opens again after the story")
    done.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !done.exists }, "Done did not close Settings")
  }

  /// A tap on a notification with Suggest a story open on Feed: the story shows, and the
  /// Suggest a story button opens its sheet again and closes it.
  @MainActor
  func testNotificationTapWithContributeOpenOnFeed() {
    let app = launch(
      extra: ["-aidr.ui.notifyStory", Self.fixtureStoryID, "-aidr.ui.notifyDelay", "25"], tab: "feed")
    let feedTab = app.tabBars.buttons["Feed"]
    if feedTab.waitForExistence(timeout: 15) { feedTab.tap() }
    let button = Driver.element(app, "brief-contribute").firstMatch
    guard button.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "notify-contribute", "no Suggest a story button on the Feed cover")
    }
    let close = app.buttons["Close"].firstMatch
    XCTAssertFalse(close.exists, "the notification fired before Suggest a story was opened, so this proves nothing")
    button.tap()
    XCTAssertTrue(app.textFields["contribute-url"].waitForExistence(timeout: 10), "the contribute sheet did not open")
    guard close.waitForExistence(timeout: 60) else {
      return failWithScreen(app, "notify-contribute-story", "the notification tap did not show the story over Suggest a story")
    }
    XCTAssertTrue(Driver.element(app, "story-headline").waitForExistence(timeout: 30), "the story sheet has no headline")
    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !close.exists }, "Close did not dismiss the story")
    XCTAssertTrue(button.waitForExistence(timeout: 10), "the Feed cover is back")
    button.tap()
    let field = app.textFields["contribute-url"]
    XCTAssertTrue(field.waitForExistence(timeout: 10), "Suggest a story opens again after the story")
    app.buttons["contribute-close"].tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !field.exists }, "Close did not dismiss the contribute sheet")
  }

  @MainActor
  private func launch(extra: [String], tab: String = "today") -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments =
      [
        "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
        "-AIDR_FIXTURE", "appstore",
        "-aidr.ui.prefs", "{}",
        "-aidr.ui.tab", tab,
      ] + extra
    app.launch()
    return app
  }
}
