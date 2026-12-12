import XCTest

/// The Feed tab: cover, a story page, the end page with the days read, the
/// day video, and the older days after today, in VI and EN and in dark mode.
/// Screenshots are kept for the CI artifact. Content is live unless a test
/// says otherwise, so these assert structure.
final class BriefJourneyTests: XCTestCase {
  /// The cover's page count when the deck first showed, before the day video joined it.
  private var launchTotal = 0

  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testBriefVietnamese() {
    // 2026-10-15 is a day whose VI archive has a video.
    let app = launch(language: "vi", locale: "vi_VN", env: ["AIDR_BRIEF_VIDEO_DATE": "2026-10-15"])
    awaitThumbnails(app, "brief-cover-thumb-1")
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
    awaitThumbnails(app, "brief-day-thumb-1")
    capture(app, "brief-day-vi")
    XCTAssertTrue(swipe(toPage: "story-", in: app, max: 3), "yesterday's first story missing")
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-day-story-vi")
  }

  @MainActor
  func testBriefEnglish() {
    let app = launch(language: "en", locale: "en_US")
    XCTAssertFalse(element(app, "brief-customize").exists, "Feed tab has the old Customize button")
    XCTAssertTrue(element(app, "brief-freshness").exists, "freshness line missing")
    awaitThumbnails(app, "brief-cover-thumb-1")
    capture(app, "brief-cover-en")
    XCTAssertTrue(swipe(to: "story-1", in: app))
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-story-en")
    XCTAssertTrue(element(app, "brief-read-more").exists || element(app, "brief-story-1-plain").exists)
    assertEnd(app)
    capture(app, "brief-end-en")
    assertOlderDay(app, language: "en")
    awaitThumbnails(app, "brief-day-thumb-1")
    capture(app, "brief-day-en")
    // A tap on a day's thumbnail opens that story, not the first one.
    let thumb = element(app, "brief-day-thumb-2")
    XCTAssertTrue(thumb.waitForExistence(timeout: 5), "day page has no second thumbnail")
    thumb.tap()
    let opened = app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier BEGINSWITH 'brief-progress-story-' AND identifier ENDSWITH '-2'")
    ).firstMatch
    XCTAssertTrue(waitFor(opened), "the thumbnail did not open story 2 of that day")
    Thread.sleep(forTimeInterval: 4)
    capture(app, "brief-day-story-en")
  }

  /// Share on a Feed story page draws the page and opens the system share sheet.
  @MainActor
  func testShareOnAStoryPageOpensTheShareSheet() {
    let app = launch(language: "en", locale: "en_US")
    XCTAssertTrue(swipe(to: "story-1", in: app))
    Thread.sleep(forTimeInterval: 2)
    let share = element(app, "brief-share-story")
    XCTAssertTrue(share.waitForExistence(timeout: 10), "story page has no share button")
    share.tap()
    let sheet = app.otherElements["ActivityListView"]
    let shown = sheet.waitForExistence(timeout: 15) || app.buttons["Copy"].waitForExistence(timeout: 5)
    if !shown { return failWithScreen(app, "brief-share-sheet", "share did not open the share sheet") }
    capture(app, "brief-share-sheet-en")
  }

  /// Read more on a story page past the first opens that story on screen,
  /// not a blank page: the pager of stories opens on the story's own page,
  /// and the page before it is the brief's previous story.
  @MainActor
  func testReadMoreOpensTheStoryOnScreen() {
    let app = launch(language: "en", locale: "en_US")
    var opened = false
    for position in 3...5 {
      XCTAssertTrue(swipe(to: "story-\(position)", in: app), "story \(position) missing")
      Thread.sleep(forTimeInterval: 1)
      let page = app.descendants(matching: .any).matching(
        NSPredicate(format: "identifier BEGINSWITH %@", "brief-story-\(position)-")
      ).firstMatch
      let more = page.buttons["brief-read-more"]
      guard more.waitForExistence(timeout: 5), more.isHittable else { continue }
      capture(app, "brief-read-more-page-en")
      more.tap()
      opened = true
      break
    }
    guard opened else { return failWithScreen(app, "brief-read-more", "no story page from 3 to 5 has Read more") }
    XCTAssertTrue(element(app, "story-screen").waitForExistence(timeout: 15), "Read more did not open a story")
    var first = ""
    let shown = Driver.poll(timeout: 15) {
      first = Driver.onScreen(app, "story-headline")?.label ?? ""
      return !first.isEmpty
    }
    if !shown { return failWithScreen(app, "brief-read-more-blank", "the story opened on a page with no headline on screen") }
    Thread.sleep(forTimeInterval: 2)
    capture(app, "brief-read-more-story-en")
    // The story is not alone: a right swipe shows the brief's story before it.
    app.swipeRight()
    var previous = ""
    let paged = Driver.poll(timeout: 10) {
      previous = Driver.onScreen(app, "story-headline")?.label ?? ""
      return !previous.isEmpty && previous != first
    }
    if !paged { return failWithScreen(app, "brief-read-more-previous", "a right swipe did not show the story before") }
    capture(app, "brief-read-more-previous-en")
  }

  /// Contribute on the cover opens the sheet; Send opens the aidr.today
  /// submit page in Safari with the link.
  @MainActor
  func testContributeFromTheCover() {
    let app = launch(language: "vi", locale: "vi_VN")
    let button = element(app, "brief-contribute")
    XCTAssertTrue(button.waitForExistence(timeout: 10), "no Contribute on the cover")
    button.tap()
    let field = app.textFields["contribute-url"]
    XCTAssertTrue(field.waitForExistence(timeout: 5), "the contribute sheet did not open")
    field.tap()
    field.typeText("example.com/ai-news?a=1&b=2")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "brief-contribute-vi")
    app.buttons["contribute-send"].tap()
    XCTAssertTrue(Driver.poll(timeout: 15) { !field.isHittable }, "Send did not open the submit page")
    captureSafari(app, "brief-contribute-safari-vi")
  }

  /// A long press on a highlighted name in a story offers "Search <name>", and
  /// that opens the Search tab on it. A long press elsewhere in the text is
  /// still the story peek (its "Open" item), so the keyword region does not
  /// swallow the rest.
  @MainActor
  func testLongPressOnAKeywordSearchesForIt() {
    let app = launch(language: "en", locale: "en_US")
    XCTAssertTrue(swipe(to: "story-1", in: app))
    Thread.sleep(forTimeInterval: 2)
    let keyword = app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier BEGINSWITH 'brief-keyword-'")
    ).firstMatch
    XCTAssertTrue(waitFor(keyword), "story 1 has no highlighted name to long press")
    let name = keyword.label.replacingOccurrences(of: "Search ", with: "")
    keyword.press(forDuration: 1.2)
    let search = app.buttons["keyword-search-action"]
    XCTAssertTrue(waitFor(search), "the keyword menu has no Search item")
    XCTAssertEqual(search.label, "Search \(name)")
    capture(app, "brief-keyword-menu-en")
    search.tap()
    let field = app.searchFields.firstMatch
    XCTAssertTrue(waitFor(field, timeout: 10), "the Search tab did not open")
    XCTAssertEqual(field.value as? String, name, "the search field does not hold the keyword")
    XCTAssertFalse(element(app, "brief-progress-story-1").exists, "the Feed stayed on screen")
    capture(app, "brief-keyword-search-en")
  }

  /// A tap on a cover thumbnail jumps to that story's page.
  @MainActor
  func testCoverThumbnailOpensItsStory() {
    let app = launch(language: "en", locale: "en_US")
    awaitThumbnails(app, "brief-cover-thumb-2")
    element(app, "brief-cover-thumb-2").tap()
    XCTAssertTrue(waitFor(element(app, "brief-progress-story-2")), "the thumbnail did not open story 2")
    XCTAssertFalse(element(app, "brief-progress-cover").exists)
    Thread.sleep(forTimeInterval: 3)
    capture(app, "brief-cover-thumb-open-en")
  }

  /// Large text: the previews give up rows instead of clipping, and the
  /// pages stay whole.
  @MainActor
  func testCoverAndDayAtLargeText() {
    let app = launch(
      language: "en", locale: "en_US", prefs: TodayJourneyTests.plist(#"{"textSize":"xxxLarge"}"#))
    awaitThumbnails(app, "brief-cover-thumb-1")
    XCTAssertTrue(element(app, "brief-cover-day").exists)
    capture(app, "brief-cover-large-en")
    assertEnd(app)
    assertOlderDay(app, language: "en")
    awaitThumbnails(app, "brief-day-thumb-1")
    XCTAssertTrue(element(app, "brief-day-open").isHittable, "the way to the whole day is pushed off screen")
    capture(app, "brief-day-large-en")
  }

  /// E-ink and Newspaper keep flat paper under the same pages.
  @MainActor
  func testFlatPresetsKeepPaper() {
    let eink = launch(language: "en", locale: "en_US", prefs: TodayJourneyTests.plist(TodayJourneyTests.einkPrefs))
    awaitThumbnails(eink, "brief-cover-thumb-1")
    capture(eink, "brief-cover-eink-en")
    eink.terminate()
    let paper = launch(language: "en", locale: "en_US", prefs: TodayJourneyTests.plist(TodayJourneyTests.newspaperPrefs))
    awaitThumbnails(paper, "brief-cover-thumb-1")
    capture(paper, "brief-cover-newspaper-en")
  }

  /// No images: every page is the topic gradient. Dark appearance. Read from
  /// the bundled fixture, so the deck, its end and the day before are the same
  /// every run and the swipes do not depend on the live edition.
  @MainActor
  func testGradientPagesInDarkMode() {
    let app = launch(
      language: "en", locale: "en_US", env: ["AIDR_BRIEF_NO_IMAGES": "1"], dark: true, fixture: true)
    awaitThumbnails(app, "brief-cover-thumb-1")
    capture(app, "brief-cover-dark-en")
    XCTAssertTrue(swipe(to: "story-2", in: app))
    XCTAssertTrue(element(app, "brief-story-2-plain").exists, "page should draw the gradient")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "brief-story-plain-en")
    assertEnd(app)
    capture(app, "brief-end-dark-en")
    assertOlderDay(app, language: "en")
    awaitThumbnails(app, "brief-day-thumb-1")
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
    if after.exists {
      XCTAssertTrue(Driver.poll(timeout: 10) { after.value as? String == "idle" }, "the player stayed mounted after leaving the page")
    }
  }

  /// A day read once opens again with no network.
  @MainActor
  func testOlderDaysOpenOffline() {
    let online = launch(language: "en", locale: "en_US")
    assertEnd(online)
    assertOlderDay(online, language: "en")
    Thread.sleep(forTimeInterval: 6)  // its stories finish loading
    online.terminate()

    let offline = launch(language: "en", locale: "en_US", env: ["AIDR_OFFLINE": "1"])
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

  /// Launches with the two days before today already read, on the Feed tab
  /// (the launch tab; tapped too, so the test does not depend on it).
  /// `fixture` reads the bundled App Store fixture (`-AIDR_FIXTURE appstore`)
  /// instead of the live edition. It has no day video.
  @MainActor
  private func launch(
    language: String, locale: String, env: [String: String] = [:], dark: Bool = false,
    prefs: String? = nil, fixture: Bool = false
  ) -> XCUIApplication {
    let app = XCUIApplication()
    var args = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale]
    if fixture { args += ["-AIDR_FIXTURE", "appstore"] }
    args += ["-brief.finishedDays", "(\"\(day(offset: -2))\",\"\(day(offset: -1))\")"]
    args += ["-aidr.ui.tab", "feed", "-aidr.read.reset", "YES"]
    // Dark mode through the reader prefs (JSON in UserDefaults "aidr.prefs",
    // given as plist data): the simulator's own appearance is shared with
    // the other journeys and did not reach the app.
    if dark { args += ["-aidr.prefs", "<7b22617070656172616e6365223a226461726b227d>"] }  // {"appearance":"dark"}
    if let prefs { args += ["-aidr.prefs", prefs] }
    app.launchArguments = args
    app.launchEnvironment = env
    app.launch()
    let tab = app.tabBars.buttons["Feed"]
    XCTAssertTrue(tab.waitForExistence(timeout: 15), "Feed tab missing")
    tab.tap()
    if !element(app, "brief-cover").waitForExistence(timeout: 45) {
      capture(app, "failure-brief")
      let tree = XCTAttachment(string: app.debugDescription)
      tree.name = "failure-tree-brief"
      tree.lifetime = .keepAlways
      add(tree)
      XCTFail("brief cover never appeared")
    }
    _ = Driver.poll(timeout: 10) { coverTotal(app) > 0 }
    launchTotal = coverTotal(app)
    Thread.sleep(forTimeInterval: 1)
    return app
  }

  /// A preview row is there, and its pictures have had a moment to load.
  @MainActor
  private func awaitThumbnails(_ app: XCUIApplication, _ id: String) {
    XCTAssertTrue(element(app, id).waitForExistence(timeout: 20), "\(id) missing: the page has no preview")
    Thread.sleep(forTimeInterval: 4)
  }

  @MainActor
  private func waitFor(_ element: XCUIElement, timeout: TimeInterval = 8) -> Bool {
    element.waitForExistence(timeout: timeout)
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
  /// takes: the cover's page count grows by one when it does.
  @MainActor
  private func awaitVideoPage(_ app: XCUIApplication) {
    if Driver.poll(timeout: 5, { coverTotal(app) > launchTotal }) { return }
    // No growth: the video may be in the deck from the start, as the page after the cover.
    swipeUpAndSettle(app)
    if progress(app, startingWith: "video-").exists { return }
    app.swipeDown()
    _ = Driver.poll(timeout: 3) { progress(app, startingWith: "cover").exists }
    let grown = Driver.poll(timeout: 25) { coverTotal(app) > launchTotal }
    if !grown { capture(app, "brief-video-page-never-added") }
  }

  /// The deck's page count as the cover reads it ("1/10"), 0 when unreadable.
  @MainActor
  private func coverTotal(_ app: XCUIApplication) -> Int {
    let cover = element(app, "brief-progress-cover")
    guard cover.exists, let value = cover.value as? String, let total = value.split(separator: "/").last else { return 0 }
    return Int(total) ?? 0
  }

  /// The id of the progress bar's current page ("brief-progress-story-2"), nil off the deck.
  @MainActor
  private func currentPage(_ app: XCUIApplication) -> String? {
    let bar = progress(app, startingWith: "")
    return bar.exists ? bar.identifier : nil
  }

  /// One swipe up, then a wait until the progress bar names another page and
  /// keeps naming it, so the next swipe never lands in the middle of this one.
  @MainActor
  private func swipeUpAndSettle(_ app: XCUIApplication, timeout: TimeInterval = 3) {
    let before = currentPage(app)
    app.swipeUp()
    settle(app, leaving: before, timeout: timeout)
  }

  @MainActor
  private func swipeDownAndSettle(_ app: XCUIApplication, timeout: TimeInterval = 3) {
    let before = currentPage(app)
    app.swipeDown()
    settle(app, leaving: before, timeout: timeout)
  }

  /// The id changes once the next page passes the middle of the screen, while
  /// the pager still moves. It has come to rest when the id reads the same
  /// twice, half a second apart.
  @MainActor
  private func settle(_ app: XCUIApplication, leaving before: String?, timeout: TimeInterval) {
    guard Driver.poll(timeout: timeout, { currentPage(app) != before }) else { return }
    var last = currentPage(app)
    for _ in 0..<6 {
      Thread.sleep(forTimeInterval: 0.5)
      let now = currentPage(app)
      if now == last { return }
      last = now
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
  /// A swipe that lands while the last page still moves can carry the pager
  /// past the target; then it swipes back down to it.
  @MainActor
  private func swipe(toPage page: String, exact: Bool = false, in app: XCUIApplication, max: Int = 16) -> Bool {
    let onTarget = { exact ? self.element(app, "brief-progress-\(page)").exists : self.progress(app, startingWith: page).exists }
    var seen: [String] = []
    for _ in 0..<max {
      if onTarget() { return true }
      swipeUpAndSettle(app)
      seen.append(currentPage(app) ?? "none")
    }
    for _ in 0..<max {
      if onTarget() { return true }
      swipeDownAndSettle(app)
      seen.append(currentPage(app) ?? "none")
    }
    if onTarget() { return true }
    let note = XCTAttachment(string: seen.joined(separator: "\n"))
    note.name = "pages-seen-\(page)"
    note.lifetime = .keepAlways
    add(note)
    return false
  }

  /// The end page names the days read: the two seeded days plus today.
  @MainActor
  private func assertEnd(_ app: XCUIApplication) {
    if !swipe(to: "end", in: app) { failWithScreen(app, "brief-end", "end page missing") }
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
      swipeUpAndSettle(app)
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

  /// Safari draws its page out of process and can take a while on a cold
  /// runner. True once the page shows any text, so a capture is not blank.
  @MainActor
  private func safariShowsPage(_ app: XCUIApplication, timeout: TimeInterval = 30) -> Bool {
    let page = app.webViews.firstMatch
    return Driver.poll(timeout: timeout) { page.exists && (page.staticTexts.count > 0 || page.links.count > 0) }
  }

  /// Captures Safari once its page has drawn; else leaves a note under the
  /// same name, so a blank screen never passes for the page.
  @MainActor
  private func captureSafari(_ app: XCUIApplication, _ name: String) {
    if safariShowsPage(app) {
      capture(app, name)
    } else {
      let note = XCTAttachment(string: "Safari did not draw the page within 30 s; no screenshot.")
      note.name = "\(name)-not-drawn"
      note.lifetime = .keepAlways
      add(note)
    }
  }

  @MainActor
  private func capture(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
