import XCTest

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

  @MainActor func testStoryNewspaperVietnamese() throws {
    try presetPage(preset: "newspaper", language: "vi", locale: "vi_VN", json: TodayJourneyTests.newspaperPrefs)
  }

  @MainActor func testStoryEinkEnglish() throws {
    try presetPage(preset: "eink", language: "en", locale: "en_US", json: TodayJourneyTests.einkPrefs)
  }

  @MainActor func testStoryNightVietnamese() throws {
    try presetPage(preset: "night", language: "vi", locale: "vi_VN", json: TodayJourneyTests.nightPrefs)
  }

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

  @MainActor func testStoryKeepsTheTabsCollapsed() throws {
    let app = launch(language: "en", locale: "en_US")
    try openFirstStory(app)
    let bar = app.tabBars.firstMatch
    XCTAssertTrue(bar.waitForExistence(timeout: 10), "a story keeps the tab bar")
    Thread.sleep(forTimeInterval: 3)
    capture(app, "story-tabs-top-en")
    let others = ["Feed", "Archive"].map { bar.buttons[$0] }
    XCTAssertTrue(others.allSatisfy { $0.exists && $0.isHittable }, "the story opened without the four tabs")

    let window = app.windows.firstMatch
    window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75))
      .press(
        forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35)),
        withVelocity: .default, thenHoldForDuration: 0.5)
    if #available(iOS 26, *) {
      let minimized = Driver.poll(timeout: 5) { others.allSatisfy { !($0.exists && $0.isHittable) } }
      capture(app, "story-tabs-collapsed-en")
      XCTAssertTrue(minimized, "the tab bar did not minimize as the story scrolled down")
    } else {
      Thread.sleep(forTimeInterval: 1.5)
      capture(app, "story-tabs-collapsed-en")
      XCTAssertTrue(others.allSatisfy { $0.exists && $0.isHittable }, "iOS 18 to 25 keeps the full bar")
    }
    XCTAssertTrue(bar.exists, "the tab bar stays while the story scrolls")
    XCTAssertTrue(
      bar.buttons.allElementsBoundByIndex.contains { $0.exists && $0.isHittable }, "the tab bar shows no tab")

    let share = app.buttons["story-share"]
    XCTAssertTrue(Driver.reveal(app, share), "the Share button never came clear of the bars")
    let barTop = bar.buttons.allElementsBoundByIndex.filter { $0.exists && !$0.frame.isEmpty }.map { $0.frame.minY }.min()
    if let barTop {
      XCTAssertLessThanOrEqual(share.frame.maxY, barTop + 1, "the tab bar covers the story's actions")
    }

    let hero = app.descendants(matching: .any)["story-hero"]
    scroll(app, until: hero, swipes: 6, down: true)
    if hero.exists, !Driver.heroPlaysVideo(app) {
      hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
      let close = app.buttons["story-gallery-close"]
      XCTAssertTrue(close.waitForExistence(timeout: 5), "the gallery did not open")
      XCTAssertFalse(bar.exists && bar.isHittable, "the tab bar shows over the picture viewer")
      close.tap()
      XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
    }

    Driver.openTab(app, "Archive")
    XCTAssertTrue(
      Driver.element(app, "archive-segment-weeks").waitForExistence(timeout: 20), "a tap on the bar did not switch to Archive")
  }

  @MainActor func testSuggestAStoryOpensTheContributeSheet() throws {
    let app = launch(language: "vi", locale: "vi_VN")
    try openFirstStory(app)
    let menu = app.descendants(matching: .any)["story-share-menu"]
    scroll(app, until: menu, swipes: 6)
    XCTAssertTrue(menu.isHittable, "more menu on the share line")
    menu.tap()
    let suggest = app.descendants(matching: .any)["story-suggest"]
    XCTAssertTrue(suggest.waitForExistence(timeout: 5), "Suggest a story in the menu")
    suggest.tap()
    let field = app.textFields["contribute-url"]
    XCTAssertTrue(field.waitForExistence(timeout: 5), "the contribute sheet did not open")
    XCTAssertTrue(app.buttons["contribute-send"].exists, "Send button")
    XCTAssertTrue(
      app.navigationBars["Gợi ý tin"].exists || app.staticTexts["Gợi ý tin"].exists, "the sheet is in Vietnamese")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "story-suggest-vi")
    app.buttons["contribute-close"].tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !field.exists }, "Close did not put the sheet away")
  }

  @MainActor func testSourcesOpenInASheet() throws {
    let app = launch(language: "en", locale: "en_US")
    try openFirstStory(app)
    let button = app.descendants(matching: .any)["story-sources-button"]
    scroll(app, until: button, swipes: 12)
    XCTAssertTrue(Driver.poll(timeout: 15) { button.isHittable }, "Sources button on the share line")
    let count = Int(button.label.prefix { $0.isNumber }) ?? 0
    XCTAssertGreaterThan(count, 0, "the button names the count, got: \(button.label)")
    let metas = app.descendants(matching: .any).matching(identifier: "story-meta").allElementsBoundByIndex.map(\.label)
    XCTAssertFalse(metas.contains { $0.contains("source") }, "the meta line names no source count, got: \(metas)")
    XCTAssertFalse(app.descendants(matching: .any)["story-sources"].exists, "the list is not inline any more")
    button.tap()
    let list = app.descendants(matching: .any)["story-sources"]
    XCTAssertTrue(list.waitForExistence(timeout: 15), "the sources sheet did not open")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "story-sources-sheet-en")
    XCTAssertFalse(app.staticTexts["MORE POSTS AND DISCUSSION"].exists, "section headers are sentence case")
    let rows = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'story-source-' AND identifier != 'story-sources-button' AND identifier != 'story-sources-done'"))
    XCTAssertEqual(rows.count, count, "the sheet lists as many sources as the button says")
    let first = rows.firstMatch
    XCTAssertTrue(first.isHittable)
    first.tap()
    XCTAssertTrue(Driver.poll(timeout: 15) { !list.isHittable }, "the source link did not open")
    captureSafari(app, "story-sources-safari-en")
  }

  @MainActor func testTagOpensSearchWithItsStories() throws {
    let app = launch(language: "en", locale: "en_US")
    try openFirstStory(app)
    if app.descendants(matching: .any)["story-hero"].waitForExistence(timeout: 10), !Driver.heroPlaysVideo(app) {
      XCTAssertTrue(app.staticTexts["story-image-credit"].firstMatch.waitForExistence(timeout: 5), "image credit")
    }
    let chip = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'story-tag-'")).firstMatch
    for _ in 0..<5 {
      scroll(app, until: chip, swipes: 6)
      if chip.exists && chip.isHittable { break }
      app.swipeLeft()
      Thread.sleep(forTimeInterval: 1)
    }
    XCTAssertTrue(chip.isHittable, "no tag chip in the first stories")
    let tag = chip.identifier.replacingOccurrences(of: "story-tag-", with: "")
    chip.tap()
    let result = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'search-result-'")).firstMatch
    if !result.waitForExistence(timeout: 15) {
      capture(app, "failure-tag-search")
      let tree = XCTAttachment(string: app.debugDescription)
      tree.name = "failure-tree-tag-search"
      tree.lifetime = .keepAlways
      add(tree)
      XCTFail("the tag search lists no story")
    }
    XCTAssertTrue(app.descendants(matching: .any)["search-count"].exists, "result count")
    let field = app.searchFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 5), "search field")
    XCTAssertEqual(field.value as? String, "#\(tag)", "the field holds the hashtag")
    capture(app, "story-tag-search-en")
  }

  @MainActor func testLanguageSwitchShowsTheEnglishColumn() throws {
    let app = launch(language: "vi", locale: "vi_VN")
    try openFirstStory(app)
    let vi = app.buttons["story-lang-vi"]
    let en = app.buttons["story-lang-en"]
    let headline = app.descendants(matching: .any)["story-headline"]
    XCTAssertTrue(vi.waitForExistence(timeout: 10), "no language switch for a Vietnamese reader")
    XCTAssertTrue(headline.waitForExistence(timeout: 10))
    Thread.sleep(forTimeInterval: 3)
    capture(app, "story-language-vi")
    guard vi.isEnabled, en.isEnabled else {
      XCTAssertTrue(vi.isEnabled ? vi.isSelected : en.isSelected, "the available column is shown")
      return
    }
    XCTAssertTrue(vi.isSelected, "Vietnamese is the default")
    let vietnamese = headline.label
    en.tap()
    let swapped = expectation(for: NSPredicate(format: "label != %@", vietnamese), evaluatedWith: headline)
    let headlinesDiffer = XCTWaiter.wait(for: [swapped], timeout: 5) == .completed
    XCTAssertTrue(en.isSelected, "English is selected")
    XCTAssertFalse(vi.isSelected, "Vietnamese stayed selected")
    Thread.sleep(forTimeInterval: 0.6)
    capture(app, "story-language-en")
    // Some stories store the same words in both columns. Selection is the proof then.
    guard headlinesDiffer else { return }
    vi.tap()
    let back = expectation(for: NSPredicate(format: "label == %@", vietnamese), evaluatedWith: headline)
    wait(for: [back], timeout: 5)
    en.tap()
    app.swipeLeft()
    let moved = expectation(for: NSPredicate(format: "label != %@", vietnamese), evaluatedWith: headline)
    wait(for: [moved], timeout: 10)
    Thread.sleep(forTimeInterval: 1)
    if app.buttons["story-lang-vi"].isEnabled {
      XCTAssertTrue(app.buttons["story-lang-vi"].isSelected, "the next story kept the English choice")
    }
  }

  @MainActor func testHeroOpensTheGallery() throws {
    let app = launch(language: "en", locale: "en_US")
    try openFirstStory(app)
    let hero = app.descendants(matching: .any)["story-hero"]
    var found = hero.waitForExistence(timeout: 10) && !Driver.heroPlaysVideo(app)
    for _ in 0..<5 where !found {
      app.swipeLeft()
      Thread.sleep(forTimeInterval: 1)
      found = hero.waitForExistence(timeout: 8) && !Driver.heroPlaysVideo(app)
    }
    guard found else {
      capture(app, "failure-story-no-hero")
      return XCTFail("no story with a picture in the first six")
    }
    hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
    let image = app.images["story-gallery-image"].firstMatch
    XCTAssertTrue(image.waitForExistence(timeout: 5), "the gallery did not open")
    XCTAssertTrue(app.buttons["story-gallery-close"].exists, "close button")
    Thread.sleep(forTimeInterval: 2)
    capture(app, "story-gallery-en")
    let fitted = image.frame
    image.doubleTap()
    XCTAssertTrue(Driver.poll(timeout: 5) { image.frame.width > fitted.width * 1.5 }, "a double tap did not zoom in")
    capture(app, "story-gallery-zoomed-en")
    image.doubleTap()
    XCTAssertTrue(Driver.poll(timeout: 5) { abs(image.frame.width - fitted.width) < 2 }, "a second double tap fits it again")

    let counter = app.descendants(matching: .any)["story-gallery-counter"]
    if counter.exists {
      XCTAssertTrue(counter.label.hasPrefix("1 / "), "counter starts at 1, got: \(counter.label)")
      var paged = false
      for _ in 0..<2 where !paged {
        app.images["story-gallery-image"].firstMatch.swipeLeft()
        paged = Driver.poll(timeout: 4, { counter.label.hasPrefix("2 / ") })
      }
      guard paged else {
        return failWithScreen(app, "story-gallery-paging", "paging did not move the counter: \(counter.label)")
      }
      Thread.sleep(forTimeInterval: 1.5)
      capture(app, "story-gallery-second-en")
      app.swipeRight()
    }

    app.swipeDown()
    XCTAssertTrue(Driver.poll(timeout: 5) { !app.buttons["story-gallery-close"].exists }, "a drag down did not close it")
    XCTAssertTrue(app.descendants(matching: .any)["story-screen"].exists, "back on the story")

    hero.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).tap()
    let close = app.buttons["story-gallery-close"]
    XCTAssertTrue(close.waitForExistence(timeout: 5), "the gallery did not reopen")
    close.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !close.exists }, "the close button did not close it")
  }

  @MainActor func testAStoryLeftPartReadOffersContinueOnToday() throws {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-AIDR_FIXTURE", "appstore",
      "-aidr.ui.tab", "today", "-aidr.read.reset", "YES",
    ]
    app.launch()
    try openFirstStory(app)
    XCTAssertTrue(app.descendants(matching: .any)["story-headline"].waitForExistence(timeout: 10))
    let window = app.windows.firstMatch
    window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
      .press(
        forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)),
        withVelocity: .slow, thenHoldForDuration: 0.5)
    Thread.sleep(forTimeInterval: 1)
    Driver.back(app)
    let row = app.descendants(matching: .any)["continue-row"]
    XCTAssertTrue(row.waitForExistence(timeout: 10), "no Continue row on Today after leaving a story part-read")
    XCTAssertTrue(row.label.hasPrefix("Continue reading: "), "the row names the story, got: \(row.label)")
    capture(app, "today-continue-en")
    app.descendants(matching: .any)["continue-dismiss"].firstMatch.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !row.exists }, "the cross did not remove the row")
  }

  @MainActor func testStoryOpensOffline() throws {
    let online = launch(language: "en", locale: "en_US")
    try openFirstStory(online)
    XCTAssertTrue(online.descendants(matching: .any)["story-headline"].waitForExistence(timeout: 10))
    Thread.sleep(forTimeInterval: 6)
    online.terminate()

    let offline = XCUIApplication()
    offline.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.ui.tab", "today"]
    offline.launchEnvironment["AIDR_OFFLINE"] = "1"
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
    XCTAssertTrue(app.descendants(matching: .any)["story-language"].exists, "language switch")
    let own = app.buttons["story-lang-\(language)"]
    if own.isEnabled { XCTAssertTrue(own.isSelected, "the reader's language is the default") }
    XCTAssertTrue(app.descendants(matching: .any)["story-share-menu"].waitForExistence(timeout: 5), "More menu")
    XCTAssertTrue(app.buttons["story-share"].exists, "Share is a button of its own, not a menu item")
    Thread.sleep(forTimeInterval: 5)
    capture(app, "story-top-\(tag)")

    app.swipeUp()
    Thread.sleep(forTimeInterval: 1)
    capture(app, "story-summary-\(tag)")
    scroll(app, until: app.descendants(matching: .any)["story-tags"], swipes: 6)
    capture(app, "story-sources-\(tag)")

    let menu = app.descendants(matching: .any)["story-share-menu"]
    scroll(app, until: menu, swipes: 6)
    menu.tap()
    let shareImage = app.descendants(matching: .any)["story-share-image"]
    XCTAssertTrue(shareImage.waitForExistence(timeout: 5), "Share as image in the menu")
    XCTAssertTrue(app.descendants(matching: .any)["story-copy"].exists, "Copy AI;DR in the menu")
    XCTAssertTrue(app.descendants(matching: .any)["story-suggest"].exists, "Suggest a story in the menu")
    capture(app, "story-share-menu-\(tag)")
    shareImage.tap()
    XCTAssertTrue(app.descendants(matching: .any)["share-preview"].waitForExistence(timeout: 10), "composer did not open")
    Thread.sleep(forTimeInterval: 3)
    XCTAssertTrue(app.descendants(matching: .any)["share-send"].exists, "Share is ready on open")
    XCTAssertFalse(app.buttons["share-bg-gradient-2"].exists, "the style controls stay closed until Edit")
    capture(app, "story-share-composer-ready-\(tag)")
    let edit = app.buttons["share-edit"]
    XCTAssertTrue(edit.waitForExistence(timeout: 5), "Edit on the ready composer")
    edit.tap()
    capture(app, "story-share-composer-1-\(tag)")

    let second = app.buttons["share-bg-gradient-2"]
    XCTAssertTrue(second.waitForExistence(timeout: 5))
    second.tap()
    Thread.sleep(forTimeInterval: 2)
    capture(app, "story-share-composer-2-\(tag)")
    attachPNG(dump, "story-share-card-\(tag)", attach: !tag.hasPrefix("dark"))

    try? FileManager.default.removeItem(atPath: dump)
    app.buttons["9:16"].tap()
    Thread.sleep(forTimeInterval: 2.5)
    capture(app, "story-share-composer-story-\(tag)")
    attachPNG(dump, "story-share-card-9x16-\(tag)", attach: !tag.hasPrefix("dark"))

    let dusk = app.buttons["share-bg-photo-dusk"]
    XCTAssertTrue(dusk.waitForExistence(timeout: 5), "photo swatch missing")
    for _ in 0..<6 where !dusk.isHittable { second.swipeRight() }
    XCTAssertTrue(dusk.isHittable, "photo swatch not reachable")
    try? FileManager.default.removeItem(atPath: dump)
    dusk.tap()
    Thread.sleep(forTimeInterval: 2.5)
    XCTAssertTrue(dusk.isSelected, "photo swatch not selected after tap")
    capture(app, "story-share-composer-photo-\(tag)")
    attachPNG(dump, "story-share-card-photo-\(tag)", attach: !tag.hasPrefix("dark"))

    let add = app.buttons["share-bg-add"]
    XCTAssertTrue(add.waitForExistence(timeout: 5), "+ swatch missing")
    for _ in 0..<4 where !add.isHittable { dusk.swipeLeft() }
    Thread.sleep(forTimeInterval: 0.6)
    capture(app, "story-share-composer-add-\(tag)")

    app.buttons["share-close"].tap()
    XCTAssertTrue(app.descendants(matching: .any)["story-share-menu"].waitForExistence(timeout: 5))
    app.descendants(matching: .any)["story-share-menu"].tap()
    app.descendants(matching: .any)["story-share-image"].tap()
    XCTAssertTrue(app.descendants(matching: .any)["share-preview"].waitForExistence(timeout: 10), "composer did not reopen")
    Thread.sleep(forTimeInterval: 3)
    app.buttons["share-edit"].tap()
    XCTAssertTrue(app.buttons["share-bg-photo-dusk"].waitForExistence(timeout: 5), "photo swatch missing after Edit")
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

  @MainActor
  private func launch(language: String, locale: String, prefs: String? = nil, extra: [String: String] = [:]) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-aidr.prefs", TodayJourneyTests.plist(prefs ?? "{}"),
      "-aidr.ui.shareReset", "YES",
      "-aidr.ui.tab", "today",
    ]
    for (key, value) in extra { app.launchEnvironment[key] = value }
    app.launch()
    return app
  }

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

  @MainActor
  private func attachPNG(_ path: String, _ name: String, attach: Bool = true) {
    guard let data = FileManager.default.contents(atPath: path) else {
      XCTFail("the rendered share card was not written to \(path)")
      return
    }
    guard attach else { return }
    let png = XCTAttachment(data: data, uniformTypeIdentifier: "public.png")
    png.name = name
    png.lifetime = .keepAlways
    add(png)
  }
}
