import XCTest

/// Story journey: open the first digest row, read the story, open "Share as
/// image" from the Share menu, pick two backgrounds, and keep the rendered
/// PNG. VI, EN, dark, the style presets, and a relaunch with no network.
/// Dark and the presets come from the app's own preferences (-aidr.prefs),
/// not the simulator's appearance, so the screenshot really is dark.
final class StoryJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor func testStoryVietnamese() throws {
    try journey(language: "vi", locale: "vi_VN", prefs: nil, tag: "vi")
  }

  @MainActor func testStoryEnglish() throws {
    try journey(language: "en", locale: "en_US", prefs: nil, tag: "en")
  }

  @MainActor func testStoryDarkMode() throws {
    try journey(language: "en", locale: "en_US", prefs: #"{"appearance":"dark"}"#, tag: "dark-en")
  }

  /// The story page in each style preset: Newspaper (serif, cream), E-ink
  /// (no color, gray picture), Night (warm text, dimmed picture).
  @MainActor func testStoryNewspaperVietnamese() throws {
    try presetPage(preset: "newspaper", language: "vi", locale: "vi_VN", json: TodayJourneyTests.newspaperPrefs)
  }

  @MainActor func testStoryEinkEnglish() throws {
    try presetPage(preset: "eink", language: "en", locale: "en_US", json: TodayJourneyTests.einkPrefs)
  }

  @MainActor func testStoryNightVietnamese() throws {
    try presetPage(preset: "night", language: "vi", locale: "vi_VN", json: TodayJourneyTests.nightPrefs)
  }

  /// Online open caches the story; a relaunch against an unreachable API still reads it.
  /// A sideways swipe pages along the list that opened the story: left shows
  /// the next story, right brings the first one back, and neither leaves the
  /// story screen.
  @MainActor func testSwipePagesBetweenStories() throws {
    let app = launch(language: "en", locale: "en_US")
    try openFirstStory(app)
    let headline = app.descendants(matching: .any)["story-headline"]
    XCTAssertTrue(headline.waitForExistence(timeout: 10))
    let first = headline.label
    app.swipeLeft()
    let next = expectation(for: NSPredicate(format: "exists == true AND label != %@", first), evaluatedWith: headline)
    wait(for: [next], timeout: 10)
    XCTAssertTrue(app.descendants(matching: .any)["story-screen"].exists, "a swipe stays on the story screen")
    app.swipeRight()
    let back = expectation(for: NSPredicate(format: "exists == true AND label == %@", first), evaluatedWith: headline)
    wait(for: [back], timeout: 10)
  }

  @MainActor func testStoryOpensOffline() throws {
    let online = launch(language: "en", locale: "en_US")
    try openFirstStory(online)
    XCTAssertTrue(online.descendants(matching: .any)["story-headline"].waitForExistence(timeout: 10))
    // The story is cached once the network answers.
    Thread.sleep(forTimeInterval: 6)
    online.terminate()

    let offline = XCUIApplication()
    offline.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
    offline.launchEnvironment["AIDR_API_BASE"] = "http://127.0.0.1:9"
    offline.launch()
    try openFirstStory(offline)
    XCTAssertTrue(offline.descendants(matching: .any)["story-headline"].waitForExistence(timeout: 10), "cached story did not paint")
    XCTAssertTrue(offline.descendants(matching: .any)["story-aidr"].exists)
    let freshness = offline.descendants(matching: .any)["story-freshness"]
    XCTAssertTrue(freshness.waitForExistence(timeout: 30), "no freshness line on a saved story")
    XCTAssertTrue(freshness.label.hasPrefix("Offline"), "saved copy must say it is offline, got: \(freshness.label)")
    Thread.sleep(forTimeInterval: 2)
    capture(offline, "story-offline-en")
  }

  // MARK: Journey

  @MainActor
  private func journey(language: String, locale: String, prefs: String?, tag: String) throws {
    let dump = "/tmp/aidr-story-card-\(tag).png"
    try? FileManager.default.removeItem(atPath: dump)

    let app = launch(language: language, locale: locale, prefs: prefs, extra: ["AIDR_SHARE_CARD_DUMP": dump])
    try openFirstStory(app)
    XCTAssertTrue(app.descendants(matching: .any)["story-headline"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.descendants(matching: .any)["story-meta"].exists)
    // The share line sits above the sources.
    XCTAssertTrue(app.descendants(matching: .any)["story-share-menu"].waitForExistence(timeout: 5), "Share menu")
    // Let the hero image arrive before the screenshot.
    Thread.sleep(forTimeInterval: 5)
    capture(app, "story-top-\(tag)")

    app.swipeUp()
    Thread.sleep(forTimeInterval: 1)
    capture(app, "story-summary-\(tag)")
    scroll(app, until: app.descendants(matching: .any)["story-tags"], swipes: 6)
    capture(app, "story-sources-\(tag)")

    // One Share menu holds the link, the AI;DR text and the image card.
    let menu = app.descendants(matching: .any)["story-share-menu"]
    scroll(app, until: menu, swipes: 6, down: true)
    menu.tap()
    let shareImage = app.descendants(matching: .any)["story-share-image"]
    XCTAssertTrue(shareImage.waitForExistence(timeout: 5), "Share as image in the menu")
    XCTAssertTrue(app.descendants(matching: .any)["story-copy"].exists, "Copy AI;DR in the menu")
    capture(app, "story-share-menu-\(tag)")
    shareImage.tap()
    XCTAssertTrue(app.descendants(matching: .any)["share-preview"].waitForExistence(timeout: 10), "composer did not open")
    Thread.sleep(forTimeInterval: 3)
    capture(app, "story-share-composer-1-\(tag)")

    let second = app.buttons["share-bg-gradient-2"]
    XCTAssertTrue(second.waitForExistence(timeout: 5))
    second.tap()
    Thread.sleep(forTimeInterval: 2)
    capture(app, "story-share-composer-2-\(tag)")
    attachPNG(dump, "story-share-card-\(tag)")

    try? FileManager.default.removeItem(atPath: dump)
    app.buttons["9:16"].tap()
    Thread.sleep(forTimeInterval: 2.5)
    capture(app, "story-share-composer-story-\(tag)")
    attachPNG(dump, "story-share-card-9x16-\(tag)")

    // A built-in photo behind the card.
    let dusk = app.buttons["share-bg-photo-dusk"]
    XCTAssertTrue(dusk.waitForExistence(timeout: 5), "photo swatch missing")
    // The row opens centered on the selected swatch: scroll back to the photos.
    for _ in 0..<6 where !dusk.isHittable { second.swipeRight() }
    XCTAssertTrue(dusk.isHittable, "photo swatch not reachable")
    try? FileManager.default.removeItem(atPath: dump)
    dusk.tap()
    Thread.sleep(forTimeInterval: 2.5)
    XCTAssertTrue(dusk.isSelected, "photo swatch not selected after tap")
    capture(app, "story-share-composer-photo-\(tag)")
    attachPNG(dump, "story-share-card-photo-\(tag)")

    // The "+" swatch that adds a photo from the library (the picker is not driven).
    let add = app.buttons["share-bg-add"]
    XCTAssertTrue(add.waitForExistence(timeout: 5), "+ swatch missing")
    for _ in 0..<4 where !add.isHittable { dusk.swipeLeft() }
    Thread.sleep(forTimeInterval: 0.6)
    capture(app, "story-share-composer-add-\(tag)")

    // Reopening the composer shows the remembered choice.
    app.buttons["share-close"].tap()
    XCTAssertTrue(app.descendants(matching: .any)["story-share-menu"].waitForExistence(timeout: 5))
    app.descendants(matching: .any)["story-share-menu"].tap()
    app.descendants(matching: .any)["story-share-image"].tap()
    XCTAssertTrue(app.descendants(matching: .any)["share-preview"].waitForExistence(timeout: 10), "composer did not reopen")
    Thread.sleep(forTimeInterval: 3)
    XCTAssertTrue(app.buttons["share-bg-photo-dusk"].isSelected, "the photo was not remembered")
    XCTAssertTrue(app.buttons["9:16"].isSelected, "the aspect was not remembered")
    capture(app, "story-share-composer-remembered-\(tag)")
  }

  @MainActor
  private func presetPage(preset: String, language: String, locale: String, json: String) throws {
    let app = launch(language: language, locale: locale, prefs: json)
    try openFirstStory(app)
    XCTAssertTrue(app.descendants(matching: .any)["story-headline"].waitForExistence(timeout: 10))
    Thread.sleep(forTimeInterval: 5)
    capture(app, "story-preset-\(preset)-top-\(language)")
    app.swipeUp()
    Thread.sleep(forTimeInterval: 1)
    capture(app, "story-preset-\(preset)-summary-\(language)")
  }

  // MARK: Helpers

  /// `prefs` is the reader-preference JSON for this launch only (-aidr.prefs).
  @MainActor
  private func launch(language: String, locale: String, prefs: String? = nil, extra: [String: String] = [:]) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-aidr.prefs", TodayJourneyTests.plist(prefs ?? "{}"),
      // The composer remembers its last choice: every launch starts from the default.
      "-aidr.ui.shareReset", "YES",
    ]
    for (key, value) in extra { app.launchEnvironment[key] = value }
    app.launch()
    return app
  }

  /// Taps the first digest row, which opens the story page.
  @MainActor
  private func openFirstStory(_ app: XCUIApplication) throws {
    let row = app.descendants(matching: .any)["digest-row-1"]
    if !row.waitForExistence(timeout: 45) {
      capture(app, "failure-story-today")
      XCTFail("digest row 1 never appeared")
      return
    }
    row.tap()
    if !app.descendants(matching: .any)["story-screen"].waitForExistence(timeout: 15) {
      capture(app, "failure-story-open")
      XCTFail("Tapping digest row 1 did not open a story")
    }
  }

  @MainActor
  private func scroll(_ app: XCUIApplication, until element: XCUIElement, swipes: Int = 8, down: Bool = false) {
    var count = 0
    while !(element.exists && element.isHittable) && count < swipes {
      if down { app.swipeDown() } else { app.swipeUp() }
      count += 1
    }
    Thread.sleep(forTimeInterval: 0.6)
  }

  @MainActor
  private func capture(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

  /// The PNG the share sheet would receive, written by the app (AIDR_SHARE_CARD_DUMP).
  @MainActor
  private func attachPNG(_ path: String, _ name: String) {
    guard let data = FileManager.default.contents(atPath: path) else {
      XCTFail("the rendered share card was not written to \(path)")
      return
    }
    let png = XCTAttachment(data: data, uniformTypeIdentifier: "public.png")
    png.name = name
    png.lifetime = .keepAlways
    add(png)
  }
}
