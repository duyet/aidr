import XCTest

/// Ways into a story that no other journey takes: a Trending row of the
/// ranked list, a trending story under Search's tags, and a tap on a notification. Both read the bundled fixture, so the
/// strip and the story are there whatever the live site holds.
final class NavigationJourneyTests: XCTestCase {
  /// The first story of `appstore.json`.
  private static let fixtureStoryID = "f1a00001c0ffee01"
  /// "Coding agent now runs the tests before it proposes a fix", served with no picture.
  private static let noPictureStoryID = "f1a00004c0ffee04"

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

  /// A search with no exact hit never ends on a bare "No results" (TestFlight
  /// feedback): a query that half matches lists the related stories, and one
  /// that matches nothing lists today's top stories.
  @MainActor
  func testSearchWithNoExactHitListsRelatedThenTopStories() {
    let app = launch(extra: [], tab: "search")
    guard Driver.element(app, "search-landing").waitForExistence(timeout: 45) else {
      return failWithScreen(app, "search-loose", "Search never showed its landing page")
    }
    let field = app.searchFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 10), "search field")
    field.tap()
    // "coding" is in one fixture headline, "banana" in none: no story has both.
    field.typeText("coding banana")
    guard Driver.element(app, "search-similar-1").waitForExistence(timeout: 10) else {
      return failWithScreen(app, "search-loose", "a half-matching query listed no related story")
    }
    XCTAssertFalse(Driver.element(app, "search-result-1").exists, "no fixture story holds both words")
    XCTAssertTrue(Driver.element(app, "search-count").exists, "the header says there is no exact match")
    attachShot(app, "search-related-en")

    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "coding banana".count) + "zzqxv")
    guard Driver.element(app, "search-top-1").waitForExistence(timeout: 10) else {
      return failWithScreen(app, "search-top", "a query that matches nothing showed no stories")
    }
    XCTAssertFalse(Driver.element(app, "search-similar-1").exists, "nothing is close to the made-up word")
    attachShot(app, "search-top-en")
  }

  /// A story with no picture starts its words below the navigation bar, and
  /// the back button never sits on the headline (TestFlight feedback: "post
  /// with no thumbnail, content is cut out at top").
  @MainActor
  func testStoryWithNoPictureStartsBelowTheBar() {
    let app = launch(extra: ["-aidr.ui.fixtureNoPicture", Self.noPictureStoryID], tab: "search")
    guard Driver.element(app, "search-landing").waitForExistence(timeout: 45) else {
      return failWithScreen(app, "no-picture", "Search never showed its landing page")
    }
    let field = app.searchFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 10), "search field")
    field.tap()
    field.typeText("coding agent")
    let row = Driver.element(app, "search-result-1")
    guard row.waitForExistence(timeout: 10) else {
      return failWithScreen(app, "no-picture", "the search found no story")
    }
    field.typeText("\n")
    Driver.tap(app, row)
    let headline = Driver.element(app, "story-headline")
    guard headline.waitForExistence(timeout: 30) else {
      return failWithScreen(app, "no-picture", "the story did not open")
    }
    XCTAssertFalse(Driver.element(app, "story-hero").exists, "the fixture served this story with a picture")
    let back = app.navigationBars.buttons.element(boundBy: 0)
    XCTAssertTrue(back.waitForExistence(timeout: 5), "back button")
    let barBottom = back.frame.maxY
    for id in ["story-language", "story-meta", "story-headline"] {
      let element = Driver.element(app, id)
      XCTAssertTrue(element.exists, "\(id) is missing")
      XCTAssertGreaterThanOrEqual(
        element.frame.minY, barBottom, "\(id) starts at \(element.frame.minY), under the bar that ends at \(barBottom)")
    }
    attachShot(app, "story-no-picture-en")
  }

  /// A notification's story is pushed on Today, not shown in a sheet, so the
  /// four tabs stay under it and back returns to Today.
  @MainActor
  func testNotificationTapOpensItsStory() {
    let app = launch(extra: ["-aidr.ui.notifyStory", Self.fixtureStoryID, "-aidr.ui.notifyDelay", "3"])
    guard notifiedStoryOpens(app, timeout: 45) else {
      return failWithScreen(app, "notify-story", "the notification tap did not open its story on Today")
    }
    XCTAssertTrue(app.tabBars.firstMatch.exists, "the tab bar stays under the notification's story")
    XCTAssertFalse(app.buttons["Close"].exists, "the story is pushed, not shown in a sheet with Close")
    attachShot(app, "notification-story-en")
    Driver.back(app)
    XCTAssertTrue(app.buttons["settings-button"].firstMatch.waitForExistence(timeout: 10), "back returns to Today")
  }

  /// A tap on a notification with Settings open closes the sheet, shows the story, and
  /// leaves Settings openable and closable afterwards.
  @MainActor
  func testNotificationTapWithSettingsOpen() {
    let app = launch(extra: ["-aidr.ui.settings", "YES", "-aidr.ui.notifyStory", Self.fixtureStoryID, "-aidr.ui.notifyDelay", "10"])
    XCTAssertTrue(Driver.element(app, "settings-done").waitForExistence(timeout: 45), "Settings did not open at launch")
    guard notifiedStoryOpens(app, timeout: 45) else {
      return failWithScreen(app, "notify-settings", "the notification tap did not replace the open Settings sheet with the story")
    }
    XCTAssertTrue(Driver.poll(timeout: 10) { !app.buttons["settings-done"].exists }, "Settings stayed over the story")
    Driver.back(app)
    let gear = app.buttons["settings-button"].firstMatch
    XCTAssertTrue(gear.waitForExistence(timeout: 10), "Today's Settings button")
    gear.tap()
    let done = app.buttons["settings-done"].firstMatch
    XCTAssertTrue(done.waitForExistence(timeout: 10), "Settings opens again after the story")
    done.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !done.exists }, "Done did not close Settings")
  }

  /// A tap on a notification with Suggest a story open on Feed: the sheet closes, the
  /// story opens on Today, and back on Feed the Suggest a story button opens its sheet
  /// again and closes it.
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
    XCTAssertFalse(
      Driver.element(app, "story-screen").exists, "the notification fired before Suggest a story was opened, so this proves nothing")
    button.tap()
    XCTAssertTrue(app.textFields["contribute-url"].waitForExistence(timeout: 10), "the contribute sheet did not open")
    guard notifiedStoryOpens(app, timeout: 60) else {
      return failWithScreen(app, "notify-contribute-story", "the notification tap did not close Suggest a story and show the story")
    }
    XCTAssertTrue(Driver.poll(timeout: 10) { !app.textFields["contribute-url"].exists }, "Suggest a story stayed over the story")
    Driver.back(app)
    Driver.openTab(app, "Feed")
    XCTAssertTrue(button.waitForExistence(timeout: 10), "the Feed cover is back")
    button.tap()
    let field = app.textFields["contribute-url"]
    XCTAssertTrue(field.waitForExistence(timeout: 10), "Suggest a story opens again after the story")
    app.buttons["contribute-close"].tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !field.exists }, "Close did not dismiss the contribute sheet")
  }

  /// The notification's story on screen, with its headline, on the Today tab.
  @MainActor
  private func notifiedStoryOpens(_ app: XCUIApplication, timeout: TimeInterval) -> Bool {
    guard Driver.element(app, "story-screen").waitForExistence(timeout: timeout),
      Driver.element(app, "story-headline").waitForExistence(timeout: 30)
    else { return false }
    let today = app.tabBars.buttons["Today"]
    // A minimized iOS 26 bar shows only the selected tab, which is Today then.
    return !today.exists || today.isSelected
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
