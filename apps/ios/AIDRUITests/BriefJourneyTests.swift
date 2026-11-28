import XCTest

/// The AI;DR tab: cover, a story page, the end page with the days read, the
/// day video, and the older days after today, in VI and EN and in dark mode.
/// Screenshots are kept for the CI artifact. Content is live, so these assert
/// structure.
final class BriefJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testBriefVietnamese() {
    // 2026-10-15 is a day whose VI archive has a video.
    let app = launch(language: "vi", locale: "vi_VN", env: ["AIDR_BRIEF_VIDEO_DATE": "2026-10-15"])
    capture(app, "brief-cover-vi")
    awaitVideoPage(app)
    XCTAssertTrue(swipe(toPage: "video-", in: app), "video page missing")
    awaitPlayerOutcome(app)
    capture(app, "brief-video-vi")
    XCTAssertTrue(swipe(to: "story-1", in: app))
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-story-vi")
    assertEnd(app)
    capture(app, "brief-end-vi")
    assertOlderDay(app, language: "vi")
    capture(app, "brief-day-vi")
    XCTAssertTrue(swipe(toPage: "story-", in: app, max: 3), "yesterday's first story missing")
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-day-story-vi")
  }

  @MainActor
  func testBriefEnglish() {
    let app = launch(language: "en", locale: "en_US")
    XCTAssertTrue(element(app, "brief-customize").exists, "Aa button missing")
    XCTAssertTrue(element(app, "brief-freshness").exists, "freshness line missing")
    capture(app, "brief-cover-en")
    XCTAssertTrue(swipe(to: "story-1", in: app))
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-story-en")
    XCTAssertTrue(element(app, "brief-read-more").exists || element(app, "brief-story-1-plain").exists)
    assertEnd(app)
    capture(app, "brief-end-en")
    assertOlderDay(app, language: "en")
    capture(app, "brief-day-en")
    XCTAssertTrue(swipe(toPage: "story-", in: app, max: 3), "yesterday's first story missing")
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-day-story-en")
  }

  /// No images: every page is the topic gradient. Dark appearance.
  @MainActor
  func testGradientPagesInDarkMode() {
    let app = launch(
      language: "en", locale: "en_US", env: ["AIDR_BRIEF_NO_IMAGES": "1"], dark: true)
    capture(app, "brief-cover-dark-en")
    XCTAssertTrue(swipe(to: "story-2", in: app))
    XCTAssertTrue(element(app, "brief-story-2-plain").exists, "page should draw the gradient")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "brief-story-plain-en")
    assertEnd(app)
    capture(app, "brief-end-dark-en")
    assertOlderDay(app, language: "en")
    capture(app, "brief-day-dark-en")
    XCTAssertTrue(swipe(toPage: "story-", in: app, max: 3), "yesterday's first story missing")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "brief-day-story-dark-en")
  }

  /// The vertical video page mounts the player by itself when it settles, and
  /// ends either playing or, where YouTube refuses the embed (a CI runner is
  /// asked to prove it is not a bot), on the poster with a way out to YouTube.
  @MainActor
  func testVideoPageAutoplaysOrFallsBack() {
    let app = launch(language: "en", locale: "en_US", env: ["AIDR_BRIEF_VIDEO_DATE": "2026-10-16"])
    awaitVideoPage(app)
    XCTAssertTrue(swipe(toPage: "video-", in: app), "video page missing")
    let state = element(app, "brief-video-state")
    XCTAssertTrue(state.waitForExistence(timeout: 5), "player state missing")
    let started = ["loading", "playing", "failed", "paused"]
    XCTAssertTrue(started.contains(state.value as? String ?? ""), "player did not mount on settle: \(String(describing: state.value))")
    capture(app, "brief-video-loading-en")
    awaitPlayerOutcome(app)
    XCTAssertTrue(element(app, "brief-video-youtube").exists, "no way out to YouTube")
    capture(app, "brief-video-en")
    // Leaving the page removes the player.
    app.swipeUp()
    Thread.sleep(forTimeInterval: 1)
    let after = element(app, "brief-video-state")
    if after.exists { XCTAssertEqual(after.value as? String, "idle") }
  }

  /// A day read once opens again with no network.
  @MainActor
  func testOlderDaysOpenOffline() {
    let online = launch(language: "en", locale: "en_US")
    assertEnd(online)
    assertOlderDay(online, language: "en")
    Thread.sleep(forTimeInterval: 6)  // its stories finish loading
    online.terminate()

    let offline = launch(language: "en", locale: "en_US", env: ["AIDR_API_BASE": "http://127.0.0.1:9"])
    Thread.sleep(forTimeInterval: 3)
    capture(offline, "brief-cover-offline-en")
    XCTAssertTrue(
      offline.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Offline'")).firstMatch.exists,
      "cover should say it is offline")
    assertEnd(offline)
    assertOlderDay(offline, language: "en")
    Thread.sleep(forTimeInterval: 1)
    capture(offline, "brief-day-offline-en")
  }

  // MARK: Helpers

  /// Launches with the two days before today already read, and opens the
  /// AI;DR tab.
  @MainActor
  private func launch(
    language: String, locale: String, env: [String: String] = [:], dark: Bool = false
  ) -> XCUIApplication {
    let app = XCUIApplication()
    var args = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale]
    args += ["-brief.finishedDays", "(\"\(day(offset: -2))\",\"\(day(offset: -1))\")"]
    // Dark mode through the reader prefs (JSON in UserDefaults "aidr.prefs",
    // given as plist data): the simulator's own appearance is shared with
    // the other journeys and did not reach the app.
    if dark { args += ["-aidr.prefs", "<7b22617070656172616e6365223a226461726b227d>"] }  // {"appearance":"dark"}
    app.launchArguments = args
    app.launchEnvironment = env
    app.launch()
    let tab = app.tabBars.buttons["AI;DR"]
    XCTAssertTrue(tab.waitForExistence(timeout: 15), "AI;DR tab missing")
    tab.tap()
    if !element(app, "brief-cover").waitForExistence(timeout: 45) {
      capture(app, "failure-brief")
      let tree = XCTAttachment(string: app.debugDescription)
      tree.name = "failure-tree-brief"
      tree.lifetime = .keepAlways
      add(tree)
      XCTFail("brief cover never appeared")
    }
    Thread.sleep(forTimeInterval: 1)
    return app
  }

  private func day(offset: Int) -> String {
    let date = Calendar.current.date(byAdding: .day, value: offset, to: Date())!
    let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

  /// The day video arrives after the feed, so the deck gains a page a moment
  /// after the cover shows. Swiping before it lands would pass the spot it
  /// takes (the cover's progress reads 1/11 with the video, 1/10 without).
  @MainActor
  private func awaitVideoPage(_ app: XCUIApplication) {
    let cover = element(app, "brief-progress-cover")
    let deadline = Date().addingTimeInterval(30)
    while Date() < deadline {
      if (cover.value as? String)?.hasSuffix("/11") == true { return }
      Thread.sleep(forTimeInterval: 1)
    }
  }

  /// The progress bar names the page the reader is on.
  @MainActor
  private func progress(_ app: XCUIApplication, startingWith prefix: String) -> XCUIElement {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier BEGINSWITH %@", "brief-progress-\(prefix)")
    ).firstMatch
  }

  /// Swipes up one page at a time until the progress bar names `page`.
  @MainActor
  private func swipe(to page: String, in app: XCUIApplication, max: Int = 16) -> Bool {
    swipe(toPage: page, exact: true, in: app, max: max)
  }

  /// Like swipe(to:), but `page` is the start of the page id (a dated page).
  @MainActor
  private func swipe(toPage page: String, exact: Bool = false, in app: XCUIApplication, max: Int = 16) -> Bool {
    for _ in 0..<max {
      if exact ? element(app, "brief-progress-\(page)").exists : progress(app, startingWith: page).exists {
        return true
      }
      app.swipeUp()
      Thread.sleep(forTimeInterval: 0.8)
    }
    return exact ? element(app, "brief-progress-\(page)").exists : progress(app, startingWith: page).exists
  }

  /// The end page names the days read: the two seeded days plus today.
  @MainActor
  private func assertEnd(_ app: XCUIApplication) {
    XCTAssertTrue(swipe(to: "end", in: app), "end page missing")
    let days = element(app, "brief-read-days")
    XCTAssertTrue(days.waitForExistence(timeout: 5))
    XCTAssertTrue(days.label.contains("3"), "expected 3 days read, got: \(days.label)")
    XCTAssertFalse(days.label.lowercased().contains("streak"))
    XCTAssertTrue(element(app, "brief-share").exists, "share button missing")
    Thread.sleep(forTimeInterval: 1)
  }

  /// Past the end page comes the day before, opened by its own page. It loads
  /// while the reader is on today, so it is there almost at once.
  @MainActor
  private func assertOlderDay(_ app: XCUIApplication, language: String) {
    var found = false
    for _ in 0..<12 {
      app.swipeUp()
      Thread.sleep(forTimeInterval: 2)
      if progress(app, startingWith: "day-").exists {
        found = true
        break
      }
    }
    if !found { capture(app, "failure-older-day-\(language)") }
    XCTAssertTrue(found, "the day before never opened")
    let page = element(app, "brief-day")
    XCTAssertTrue(page.waitForExistence(timeout: 5))
    XCTAssertTrue(element(app, "brief-day-title").exists)
    XCTAssertTrue(element(app, "brief-day-open").exists, "link to the whole day missing")
    Thread.sleep(forTimeInterval: 1)
  }

  /// The player either plays or, within its timeout, gives up on the poster.
  @MainActor
  private func awaitPlayerOutcome(_ app: XCUIApplication) {
    let state = element(app, "brief-video-state")
    XCTAssertTrue(state.waitForExistence(timeout: 10), "player state missing")
    let deadline = Date().addingTimeInterval(30)
    while Date() < deadline {
      let value = state.value as? String ?? ""
      if value == "playing" || value == "failed" { break }
      Thread.sleep(forTimeInterval: 1)
    }
    Thread.sleep(forTimeInterval: 1)
  }

  @MainActor
  private func capture(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
