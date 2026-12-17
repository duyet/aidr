import XCTest

final class BriefJourneyTests: XCTestCase {
  private var launchTotal = 0

  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testBriefVietnamese() {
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

  @MainActor
  func testShareOnAStoryPageOpensTheShareSheet() {
    let app = launch(language: "en", locale: "en_US")
    XCTAssertTrue(swipe(to: "story-1", in: app))
    Thread.sleep(forTimeInterval: 2)
    let page = app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier BEGINSWITH %@", "brief-story-1-")
    ).firstMatch
    let share = page.buttons["brief-share-story"]
    XCTAssertTrue(share.waitForExistence(timeout: 10), "story page has no share button")
    share.tap()
    let sheet = app.otherElements["ActivityListView"]
    let shown = sheet.waitForExistence(timeout: 15) || app.buttons["Copy"].waitForExistence(timeout: 5)
    if !shown { return failWithScreen(app, "brief-share-sheet", "share did not open the share sheet") }
    capture(app, "brief-share-sheet-en")
  }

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
    app.swipeRight()
    var previous = ""
    let paged = Driver.poll(timeout: 10) {
      previous = Driver.onScreen(app, "story-headline")?.label ?? ""
      return !previous.isEmpty && previous != first
    }
    if !paged { return failWithScreen(app, "brief-read-more-previous", "a right swipe did not show the story before") }
    capture(app, "brief-read-more-previous-en")
  }

  @MainActor
  func testContributeFromTheCover() {
    let app = launch(language: "vi", locale: "vi_VN", extra: ["-aidr.contribute.stub"])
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
    let status = element(app, "contribute-status")
    XCTAssertTrue(
      Driver.poll(timeout: 10) { status.label.contains("Đã gửi") },
      "Send did not confirm in the app")
    XCTAssertTrue(field.exists, "Suggest a story left the app")
    capture(app, "brief-contribute-sent-vi")
  }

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
    app.swipeUp()
    Thread.sleep(forTimeInterval: 1)
    let after = element(app, "brief-video-state")
    if after.exists {
      XCTAssertTrue(Driver.poll(timeout: 10) { after.value as? String == "idle" }, "the player stayed mounted after leaving the page")
    }
  }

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

  @MainActor
  private func launch(
    language: String, locale: String, env: [String: String] = [:], dark: Bool = false,
    prefs: String? = nil, fixture: Bool = false, extra: [String] = []
  ) -> XCUIApplication {
    let app = XCUIApplication()
    var args = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale]
    args += extra
    if fixture { args += ["-AIDR_FIXTURE", "appstore"] }
    args += ["-brief.finishedDays", "(\"\(day(offset: -2))\",\"\(day(offset: -1))\")"]
    args += ["-aidr.ui.tab", "feed", "-aidr.read.reset", "YES"]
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

  @MainActor
  private func awaitVideoPage(_ app: XCUIApplication) {
    if Driver.poll(timeout: 5, { coverTotal(app) > launchTotal }) { return }
    swipeUpAndSettle(app)
    if progress(app, startingWith: "video-").exists { return }
    app.swipeDown()
    _ = Driver.poll(timeout: 3) { progress(app, startingWith: "cover").exists }
    let grown = Driver.poll(timeout: 25) { coverTotal(app) > launchTotal }
    if !grown { capture(app, "brief-video-page-never-added") }
  }

  @MainActor
  private func coverTotal(_ app: XCUIApplication) -> Int {
    let cover = element(app, "brief-progress-cover")
    guard cover.exists, let value = cover.value as? String, let total = value.split(separator: "/").last else { return 0 }
    return Int(total) ?? 0
  }

  @MainActor
  private func currentPage(_ app: XCUIApplication) -> String? {
    let bar = progress(app, startingWith: "")
    return bar.exists ? bar.identifier : nil
  }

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

  @MainActor
  private func progress(_ app: XCUIApplication, startingWith prefix: String) -> XCUIElement {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier BEGINSWITH %@", "brief-progress-\(prefix)")
    ).firstMatch
  }

  @MainActor
  private func swipe(to page: String, in app: XCUIApplication, max: Int = 16) -> Bool {
    swipe(toPage: page, exact: true, in: app, max: max)
  }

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
  private func safariShowsPage(_ app: XCUIApplication, timeout: TimeInterval = 30) -> Bool {
    let page = app.webViews.firstMatch
    return Driver.poll(timeout: timeout) { page.exists && (page.staticTexts.count > 0 || page.links.count > 0) }
  }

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
