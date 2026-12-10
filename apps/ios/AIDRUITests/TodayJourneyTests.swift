import XCTest

/// The Today journey a reader takes, in both languages: the top of the
/// edition, "Show more", the ranked list, a category chip, search, and a
/// relaunch with the network gone. Screenshots are kept for the CI artifact.
/// Assertions are about structure, never about the day's text.
final class TodayJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testTodayVietnamese() {
    let app = launch(language: "vi", locale: "vi_VN")
    assertDigest(app)
    XCTAssertTrue(app.staticTexts["Hôm nay"].exists || app.buttons["Hôm nay"].exists, "VI tab label")
    journey(app, lang: "vi")
  }

  @MainActor
  func testTodayEnglish() {
    let app = launch(language: "en", locale: "en_US")
    assertDigest(app)
    journey(app, lang: "en")
  }

  /// The Aa button presents Settings as a sheet.
  @MainActor
  func testAaOpensSettingsSheet() {
    let app = launch(language: "en", locale: "en_US")
    let aa = app.buttons["settings-button"]
    XCTAssertTrue(aa.waitForExistence(timeout: 20), "Aa button")
    aa.tap()
    Thread.sleep(forTimeInterval: 1.5)
    XCTAssertFalse(aa.isHittable, "the sheet covers the Today toolbar")
    capture(app, "today-settings-en")
  }

  @MainActor
  func testTodayDarkMode() {
    let app = launch(language: "en", locale: "en_US", prefs: Self.darkPrefs)
    assertDigest(app)
    capture(app, "today-dark-top-en")
    showRanked(app)
    capture(app, "today-dark-ranked-en")
  }

  /// Reader prefs reach the list: newspaper layout (lead card, serif headline,
  /// summaries) with both languages, and comfortable with one highlight color.
  @MainActor
  func testTodayLayoutsFollowReaderPrefs() {
    let newspaper = launch(language: "vi", locale: "vi_VN", prefs: "<7b226c61796f7574223a226e6577737061706572222c2273756d6d6172696573223a747275652c2262696c696e6775616c223a747275652c2264696765737456696577223a22696d616765227d>")
    assertDigest(newspaper)
    showRanked(newspaper)
    XCTAssertTrue(element(newspaper, "ranked-row-1").waitForExistence(timeout: 20))
    Thread.sleep(forTimeInterval: 3)
    capture(newspaper, "today-newspaper-vi")
    newspaper.terminate()

    let comfortable = launch(language: "en", locale: "en_US", prefs: "<7b226c61796f7574223a22636f6d666f727461626c65222c2273756d6d6172696573223a747275652c227468756d626e61696c73223a747275652c22686967686c69676874223a226f6e65222c22616363656e74223a22626c7565227d>")
    assertDigest(comfortable)
    showRanked(comfortable)
    XCTAssertTrue(element(comfortable, "ranked-row-1").waitForExistence(timeout: 20))
    Thread.sleep(forTimeInterval: 3)
    capture(comfortable, "today-comfortable-en")
  }

  /// The style presets on Today: Newspaper in Vietnamese, E-ink in English, Night in Vietnamese.
  /// Each shows its own paper, type, row surfaces and picture filter.
  @MainActor
  func testPresetNewspaperVietnamese() {
    presetJourney(preset: "newspaper", language: "vi", locale: "vi_VN", json: Self.newspaperPrefs)
  }

  @MainActor
  func testPresetEinkEnglish() {
    presetJourney(preset: "eink", language: "en", locale: "en_US", json: Self.einkPrefs)
  }

  @MainActor
  func testPresetNightVietnamese() {
    presetJourney(preset: "night", language: "vi", locale: "vi_VN", json: Self.nightPrefs)
  }

  @MainActor
  private func presetJourney(preset: String, language: String, locale: String, json: String) {
    let app = launch(language: language, locale: locale, prefs: Self.plist(json))
    assertDigest(app)
    capture(app, "today-preset-\(preset)-top-\(language)")
    showRanked(app)
    XCTAssertTrue(element(app, "ranked-row-1").waitForExistence(timeout: 20))
    Thread.sleep(forTimeInterval: 3)
    capture(app, "today-preset-\(preset)-ranked-\(language)")
  }

  /// Online launch writes the snapshot; a relaunch whose API calls all fail
  /// still paints the edition from disk, says it is offline, and draws the
  /// pictures it saved: the thumbnail URLs are the ones the online run asked for.
  @MainActor
  func testOfflineRelaunchPaintsFromCache() {
    let online = launch(language: "en", locale: "en_US")
    assertDigest(online)
    Thread.sleep(forTimeInterval: 6)
    let shown = (1...3).filter { row(online, $0).exists && row(online, $0).isHittable }
    let counts = shown.map { Driver.colorCount(row(online, $0).screenshot()) }
    let best = zip(shown, counts).max { $0.1 < $1.1 }
    XCTAssertGreaterThanOrEqual(best?.1 ?? 0, 150, "no digest row of the first three shows a picture online (colors \(counts))")
    online.terminate()

    let offline = XCUIApplication()
    offline.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.ui.tab", "today"]
    offline.launchEnvironment["AIDR_OFFLINE"] = "1"
    offline.launch()
    XCTAssertTrue(row(offline, 1).waitForExistence(timeout: 5), "cached digest did not paint")
    XCTAssertTrue(element(offline, "offline-note").waitForExistence(timeout: 30))
    if let best {
      let target = row(offline, best.0)
      var colors = 0
      let painted = Driver.poll(timeout: 20) {
        colors = target.exists ? Driver.colorCount(target.screenshot()) : 0
        return Double(colors) >= Double(best.1) * 0.7
      }
      XCTAssertTrue(painted, "row \(best.0) lost its picture offline: \(colors) colors, \(best.1) online")
    }
    capture(offline, "today-offline")
  }

  // MARK: Journey

  @MainActor
  private func journey(_ app: XCUIApplication, lang: String) {
    XCTAssertTrue(element(app, "day-header").exists, "day header")
    XCTAssertTrue(app.buttons["topic-menu"].exists, "topic menu")
    XCTAssertTrue(element(app, "brief-header").exists, "The brief header under the lead")
    XCTAssertFalse(element(app, "ranked-header").exists, "the brief shows no ranked list under it")
    capture(app, "today-top-\(lang)")

    // Show more steps the digest: more rows than the first 8.
    let shown = Driver.digestLabels(app).count
    XCTAssertLessThanOrEqual(shown, 8, "digest starts at 8 rows")
    let more = element(app, "digest-more")
    // Brief mode ends at Show more, so it cannot scroll far above the floating tab bar.
    scroll(app, until: "digest-more", fraction: 0.9)
    XCTAssertTrue(more.exists, "Show more")
    more.tap()
    XCTAssertTrue(Driver.poll(timeout: 20) { Driver.digestLabels(app).count > shown }, "digest grows past 8 rows")

    // The ranked list, from the menu's Show section.
    showRanked(app)
    XCTAssertTrue(element(app, "ranked-row-1").waitForExistence(timeout: 20), "ranked list")
    Thread.sleep(forTimeInterval: 3)  // thumbnails
    capture(app, "today-ranked-\(lang)")

    // A topic from the menu filters the list; All topics clears it.
    let chip = openMenu(app, item: "identifier BEGINSWITH 'chip-' AND identifier != 'chip-all'")
    XCTAssertTrue(chip.waitForExistence(timeout: 5), "topic item")
    chip.tap()
    Thread.sleep(forTimeInterval: 1)
    capture(app, "today-chip-\(lang)")
    openMenu(app, item: "identifier == 'chip-all'").tap()

    // A trending tag filters too (when today's stories match one).
    let menu = app.buttons["topic-menu"]
    menu.tap()
    let tagItem = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'tag-'")).firstMatch
    if tagItem.waitForExistence(timeout: 3) {
      tagItem.tap()
      Thread.sleep(forTimeInterval: 1)
      capture(app, "today-tag-\(lang)")
      openMenu(app, item: "identifier == 'chip-all'").tap()
    } else {
      element(app, "chip-all").tap()
    }

    // Back to the brief: the menu's Count writes the preference and keeps the lead on top.
    // The old digest-view switch is gone: a row is the story's headline, not 2 or 3 lines.
    menu.tap()
    XCTAssertFalse(element(app, "digest-view-rows3").exists, "no digest view choice")
    XCTAssertFalse(element(app, "digest-menu").exists, "the digest menu is the topic menu now")
    let brief = element(app, "today-mode-brief")
    XCTAssertTrue(brief.waitForExistence(timeout: 5), "Show: the brief")
    brief.tap()
    XCTAssertTrue(row(app, 1).waitForExistence(timeout: 10), "digest after the switch")
    // The first tap can land while the closing menu is still settling and open
    // nothing (CI run 48420785624: no menu item in the tree), so tap again until
    // the menu shows, then scroll Count (the last section) into view.
    let count = element(app, "digest-count-12")
    // chip-all stays in the tree while the old menu fades, so wait for it to go
    // before the tap, or the tap lands on the closing menu.
    XCTAssertTrue(Driver.poll(timeout: 10) { !element(app, "chip-all").exists }, "the menu closed")
    for _ in 0..<3 where !count.exists {
      menu.tap()
      _ = count.waitForExistence(timeout: 4)
    }
    for _ in 0..<4 where count.exists && !count.isHittable {
      app.windows.firstMatch.swipeUp()
    }
    XCTAssertTrue(count.waitForExistence(timeout: 5), "Count: 12")
    count.tap()
    XCTAssertTrue(row(app, 1).waitForExistence(timeout: 10), "digest after the count")
    Thread.sleep(forTimeInterval: 3)
    capture(app, "today-digest-count-\(lang)")

    // Search lives in the Search tab: every loaded story, results with a count.
    Driver.openSearch(app, label: lang == "vi" ? "Tìm kiếm" : "Search")
    let field = app.searchFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 10), "search field")
    field.tap()
    field.typeText("ai")
    XCTAssertTrue(element(app, "search-result-1").waitForExistence(timeout: 10), "search results")
    // Return puts the keyboard away, and its first-run typing tip with it,
    // which otherwise covers the results in the capture.
    field.typeText("\n")
    XCTAssertTrue(Driver.poll(timeout: 5) { app.keyboards.count == 0 }, "the keyboard stayed up")
    XCTAssertTrue(element(app, "search-result-1").exists, "results left with the keyboard")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "today-search-\(lang)")
  }

  /// Opens the topic menu and returns the menu item that matches `predicate`.
  @MainActor
  @discardableResult
  private func openMenu(_ app: XCUIApplication, item predicate: String) -> XCUIElement {
    // The menu is a wrapper and a button with one id; the button is the one to tap.
    let menu = app.buttons["topic-menu"]
    XCTAssertTrue(menu.waitForExistence(timeout: 5), "topic menu")
    menu.tap()
    return app.buttons.matching(NSPredicate(format: predicate)).firstMatch
  }

  /// Show: All stories, then wait for the ranked list's header.
  @MainActor
  private func showRanked(_ app: XCUIApplication) {
    let item = openMenu(app, item: "identifier == 'today-mode-ranked'")
    XCTAssertTrue(item.waitForExistence(timeout: 5), "Show: all stories")
    item.tap()
    XCTAssertTrue(element(app, "ranked-header").waitForExistence(timeout: 10), "ranked header")
  }

  // MARK: Helpers

  /// Reader prefs as plist data for the "aidr.prefs" key: {} (all defaults)
  /// or {"appearance":"dark"}. The simulator's own appearance is shared with
  /// the other journeys, and prefs a journey changes must not leak into the next.
  static let defaultPrefs = "<7b7d>"
  static let darkPrefs = "<7b22617070656172616e6365223a226461726b227d>"

  /// The look fields of each preset (ReaderPreset.apply), as the JSON the app saves.
  static let newspaperPrefs = #"{"appearance":"cream","bodyFont":"serif","headFont":"serif","accent":"rose","highlight":"one","layout":"newspaper"}"#
  static let einkPrefs = #"{"appearance":"eink","bodyFont":"sans","headFont":"sans","textSize":"xLarge","highlight":"none","layout":"comfortable"}"#
  static let nightPrefs = #"{"appearance":"night","bodyFont":"sans","headFont":"sans","highlight":"one","layout":"comfortable"}"#

  /// JSON as the plist data literal `-aidr.prefs` takes: <7b7d> is {}.
  static func plist(_ json: String) -> String {
    "<" + json.utf8.map { String(format: "%02x", $0) }.joined() + ">"
  }

  @MainActor
  private func launch(language: String, locale: String, prefs: String = TodayJourneyTests.defaultPrefs) -> XCUIApplication {
    let app = XCUIApplication()
    // The app opens on Feed; these journeys start on Today.
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale, "-aidr.prefs", prefs, "-aidr.ui.tab", "today",
    ]
    app.launch()
    return app
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

  @MainActor
  private func row(_ app: XCUIApplication, _ rank: Int) -> XCUIElement {
    element(app, "digest-row-\(rank)")
  }

  /// Drags in short steps (about a third of the window) until `id` sits
  /// between the navigation bar and `fraction` of the window height.
  @MainActor
  private func scroll(_ app: XCUIApplication, until id: String, up: Bool = false, fraction: Double = 0.6) {
    let target = element(app, id)
    let window = app.windows.firstMatch
    let height = window.frame.height
    for _ in 0..<30 {
      // Clear of the navigation bar above 110pt.
      if target.exists, target.frame.minY > 110, up || target.frame.minY < height * fraction { return }
      // Overshot: the target sits under the bars, so step back down the page.
      let back = up || (target.exists && target.frame.minY <= 110)
      // Drag from the left margin, where no row's tap target starts a navigation.
      let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: back ? 0.45 : 0.75))
      let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: back ? 0.7 : 0.45))
      start.press(forDuration: 0.05, thenDragTo: end)
    }
    capture(app, "failure-today-scroll-\(id)")
    XCTFail("never scrolled to \(id)")
  }

  @MainActor
  private func assertDigest(_ app: XCUIApplication) {
    if !row(app, 1).waitForExistence(timeout: 45) {
      let name = self.name.components(separatedBy: " ").last?.trimmingCharacters(in: CharacterSet(charactersIn: "]")) ?? "test"
      capture(app, "failure-\(name)")
      let tree = XCTAttachment(string: app.debugDescription)
      tree.name = "failure-tree-\(name)"
      tree.lifetime = .keepAlways
      add(tree)
      XCTFail("digest row 1 never appeared")
      return
    }
    XCTAssertTrue(element(app, "day-header").exists)
    // Let the first thumbnails arrive before the screenshot.
    _ = app.images.firstMatch.waitForExistence(timeout: 5)
    Thread.sleep(forTimeInterval: 4)
  }

  @MainActor
  private func capture(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
