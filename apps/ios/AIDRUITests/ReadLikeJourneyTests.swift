import XCTest

/// Read and like on the Feed: a story opened with Read more leaves the Feed
/// when the reader comes back, "Show read stories" brings it back, and the
/// heart likes a story on the story screen and on its Feed page alike.
/// Content is live, so the test follows whichever story it opened.
final class ReadLikeJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testReadStoryLeavesTheFeedAndComesBack() {
    let app = launch()
    // A story page past the first few, with Read more.
    var position = 0
    for candidate in 3...6 {
      guard swipe(to: "story-\(candidate)", in: app) else { continue }
      if storyPage(app, candidate).buttons["brief-read-more"].waitForExistence(timeout: 3) {
        position = candidate
        break
      }
    }
    guard position > 0 else { return failWithScreen(app, "read-like-page", "no story page from 3 to 6 has Read more") }
    let page = storyPage(app, position)
    XCTAssertTrue(page.buttons["brief-like"].exists, "the Feed page has no heart")
    page.buttons["brief-read-more"].tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "Read more did not open a story")

    // Like it on the story screen. The actions row sits under the summary and
    // the tags: scroll the page down to it. Pages beside it carry the same identifier.
    XCTAssertTrue(Driver.poll(timeout: 15) { Driver.onScreen(app, "story-headline") != nil }, "the story never painted")
    for _ in 0..<16 where Driver.onScreen(app, "story-like") == nil {
      Driver.nudge(app)
      _ = Driver.poll(timeout: 1.5) { Driver.onScreen(app, "story-like") != nil }
    }
    guard let heart = Driver.onScreen(app, "story-like") else {
      return failWithScreen(app, "read-like-story-heart", "no heart on the story screen")
    }
    XCTAssertFalse(heart.isSelected, "a story starts not liked")
    heart.tap()
    XCTAssertTrue(Driver.poll(timeout: 3) { Driver.onScreen(app, "story-like")?.isSelected == true }, "the heart did not fill")
    attachShot(app, "read-like-story-liked-en")

    // Back on the Feed the story is gone, and the page before it is not it either.
    Driver.back(app)
    XCTAssertTrue(Driver.element(app, "brief-cover").waitForExistence(timeout: 10) || progressExists(app), "not back on the Feed")
    XCTAssertTrue(
      Driver.poll(timeout: 5) { !progress(app, "story-\(position)").exists }, "the story just read is still on screen")
    attachShot(app, "read-like-after-back-en")
    swipe(app, down: true)
    XCTAssertFalse(progress(app, "story-\(position)").exists, "the story just read is still in the Feed")

    // "Show read stories" on the end page brings it back.
    guard swipe(to: "end", in: app) else { return failWithScreen(app, "read-like-end", "end page missing") }
    let toggle = Driver.element(app, "brief-end-show-read")
    XCTAssertTrue(toggle.waitForExistence(timeout: 15), "no Show read stories on the end page")
    attachShot(app, "read-like-end-en")
    let control = toggle.switches.firstMatch.exists ? toggle.switches.firstMatch : toggle
    XCTAssertEqual(control.value as? String, "0")
    control.tap()
    XCTAssertTrue(Driver.poll(timeout: 3) { (control.value as? String) == "1" }, "the switch did not turn on")
    var back = false
    for _ in 0..<16 {
      if progress(app, "story-\(position)").exists {
        back = true
        break
      }
      swipe(app, down: true)
    }
    XCTAssertTrue(back, "Show read stories did not bring the story back")

    // The like made on the story screen shows on the Feed page; a tap takes it back.
    let feedHeart = storyPage(app, position).buttons["brief-like"]
    XCTAssertTrue(feedHeart.waitForExistence(timeout: 15), "the Feed page has no heart")
    XCTAssertTrue(feedHeart.isSelected, "the like from the story screen is missing on the Feed")
    attachShot(app, "read-like-feed-liked-en")
    feedHeart.tap()
    XCTAssertTrue(Driver.poll(timeout: 3) { !feedHeart.isSelected }, "a second tap did not take the like back")
    feedHeart.tap()
    XCTAssertTrue(Driver.poll(timeout: 3) { feedHeart.isSelected }, "a tap did not like the story")
  }

  // MARK: Helpers

  /// English, nothing read or liked, on the Feed tab.
  @MainActor
  private func launch() -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.ui.tab", "feed", "-aidr.read.reset", "YES",
      "-aidr.prefs", Driver.defaultPrefs,
    ]
    app.launch()
    let tab = app.tabBars.buttons["Feed"]
    XCTAssertTrue(tab.waitForExistence(timeout: 15), "Feed tab missing")
    tab.tap()
    if !Driver.element(app, "brief-cover").waitForExistence(timeout: 45) {
      failWithScreen(app, "read-like-cover", "brief cover never appeared")
    }
    Thread.sleep(forTimeInterval: 1)
    return app
  }

  @MainActor
  private func storyPage(_ app: XCUIApplication, _ position: Int) -> XCUIElement {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier BEGINSWITH %@", "brief-story-\(position)-")
    ).firstMatch
  }

  /// The progress bar names the page on screen.
  @MainActor
  private func progress(_ app: XCUIApplication, _ page: String) -> XCUIElement {
    Driver.element(app, "brief-progress-\(page)")
  }

  @MainActor
  private func progressExists(_ app: XCUIApplication) -> Bool {
    app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'brief-progress-'")).firstMatch.exists
  }

  @MainActor
  // The deck length follows the live feed, so allow a long run of pages before giving up.
  private func swipe(to page: String, in app: XCUIApplication, max: Int = 40) -> Bool {
    for _ in 0..<max {
      if progress(app, page).exists { return true }
      swipe(app, down: false)
    }
    return Driver.poll(timeout: 10) { progress(app, page).exists }
  }

  /// The id of the progress bar's current page, nil off the deck.
  @MainActor
  private func currentPage(_ app: XCUIApplication) -> String? {
    let bar = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'brief-progress-'")).firstMatch
    return bar.exists ? bar.identifier : nil
  }

  /// One swipe, then a wait until the progress bar names another page, so the
  /// next swipe never lands in the middle of this one.
  @MainActor
  private func swipe(_ app: XCUIApplication, down: Bool, timeout: TimeInterval = 3) {
    let before = currentPage(app)
    if down { app.swipeDown() } else { app.swipeUp() }
    _ = Driver.poll(timeout: timeout) { currentPage(app) != before }
  }
}
