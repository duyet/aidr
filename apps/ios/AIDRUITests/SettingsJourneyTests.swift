import XCTest

/// The Settings sheet in both languages, in dark and black, in cream with the
/// serif font and a violet accent, and at the largest text size, plus Today in
/// the same looks behind it. `-aidr.ui.settings YES` opens the sheet at launch
/// (the "Aa" button is Today's). `-aidr.ui.prefs <json>` sets the reader
/// preferences for that launch only: the app puts the saved ones back after
/// applying them, so no later test inherits a look. Only the test that taps a
/// swatch saves, and it ends with Reset; the language test ends back on
/// System. The notification permission alert is never raised: the switch is
/// seeded on and no test taps it.
final class SettingsJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testSettingsVietnamese() {
    let app = launch(language: "vi", locale: "vi_VN")
    assertSettings(app)
    capture(app, "settings-main-vi")
    openPage(app, "settings-row-layout", expect: "settings-layout")
    capture(app, "settings-layout-vi")
    back(app, to: "settings-row-layout")
    openPage(app, "settings-row-notifications", expect: "settings-notify-time")
    // The test button sits below the per-kind switches: the form builds it
    // only once it scrolls near the screen.
    scroll(app, to: "settings-test-button")
    XCTAssertTrue(element(app, "settings-test-button").exists, "test notification button")
    capture(app, "settings-notify-vi")
    back(app, to: "settings-row-notifications")
    openPage(app, "settings-row-about", expect: "settings-version")
    capture(app, "settings-links-vi")
    back(app, to: "settings-row-about")
    openPrivacy(app, language: "vi")
  }

  @MainActor
  func testSettingsEnglish() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    capture(app, "settings-main-en")
    openPage(app, "settings-row-layout", expect: "settings-layout")
    capture(app, "settings-layout-en")
    back(app, to: "settings-row-layout")
    openPage(app, "settings-row-about", expect: "settings-version")
    // The bundled source icons are credited to their owners.
    XCTAssertTrue(element(app, "settings-mark-credits").exists, "source mark credit line")
    capture(app, "settings-links-en")
    back(app, to: "settings-row-about")
    openPrivacy(app, language: "en")
    openPage(app, "settings-row-storage", expect: "settings-cache-clear", up: false)
    XCTAssertTrue(element(app, "settings-cache-size").exists, "stored size row")
    XCTAssertTrue(element(app, "settings-cache-checked").exists, "last checked row")
    capture(app, "settings-storage-en")
    let checkedBefore = element(app, "settings-cache-checked").label
    // Last: the dialog stays up (iOS 26 anchors it to the button, with no Cancel row).
    Driver.tap(app, element(app, "settings-cache-clear"))
    let confirm = app.buttons.matching(NSPredicate(format: "label == 'Clear cache' AND identifier != 'settings-cache-clear'"))
    XCTAssertTrue(confirm.firstMatch.waitForExistence(timeout: 5), "clearing asks first")
    capture(app, "settings-storage-confirm-en")
    // Confirming empties the stored content: the last-checked row goes back to "Never".
    confirm.firstMatch.tap()
    let checked = element(app, "settings-cache-checked")
    expectation(for: NSPredicate(format: "label != %@", checkedBefore), evaluatedWith: checked)
    waitForExpectations(timeout: 10)
    capture(app, "settings-storage-cleared-en")
  }

  @MainActor
  func testCreamSerifViolet() {
    let prefs = #"{"appearance":"cream","bodyFont":"serif","headFont":"serif","accent":"violet"}"#
    let sheet = launch(language: "en", locale: "en_US", prefs: prefs)
    assertSettings(sheet)
    capture(sheet, "settings-cream-en")
    sheet.terminate()

    let today = launch(language: "en", locale: "en_US", prefs: prefs, settings: false)
    settleToday(today)
    capture(today, "today-cream-serif-violet-en")
  }

  @MainActor
  func testDarkVietnamese() {
    let prefs = #"{"appearance":"dark"}"#
    let sheet = launch(language: "vi", locale: "vi_VN", prefs: prefs)
    assertSettings(sheet)
    capture(sheet, "settings-dark-vi")
    sheet.terminate()

    let today = launch(language: "vi", locale: "vi_VN", prefs: prefs, settings: false)
    settleToday(today)
    capture(today, "today-dark-vi")
  }

  @MainActor
  func testBlackBlueVietnamese() {
    let prefs = #"{"appearance":"black","accent":"blue"}"#
    let sheet = launch(language: "vi", locale: "vi_VN", prefs: prefs)
    assertSettings(sheet)
    capture(sheet, "settings-black-vi")
    sheet.terminate()

    let today = launch(language: "vi", locale: "vi_VN", prefs: prefs, settings: false)
    settleToday(today)
    capture(today, "today-black-vi")
  }

  @MainActor
  func testLargestTextEnglish() {
    let app = launch(language: "en", locale: "en_US", prefs: #"{"textSize":"xxxLarge"}"#)
    assertSettings(app)
    capture(app, "settings-large-en")
  }

  /// Language is the first row of the sheet, above the preset cards, and its
  /// page lists System, Tiếng Việt and English, the chosen one checked.
  @MainActor
  func testLanguageIsTheFirstSection() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    let row = element(app, "settings-row-language")
    XCTAssertTrue(row.waitForExistence(timeout: 10), "Language row")
    XCTAssertLessThan(
      row.frame.minY, element(app, "settings-preset-ios").frame.minY, "language sits above the preset cards")
    capture(app, "settings-language-first-en")
    openPage(app, "settings-row-language", expect: "settings-language-system")
    for id in ["settings-language-vi", "settings-language-en"] {
      XCTAssertTrue(element(app, id).exists, id)
    }
    XCTAssertTrue(element(app, "settings-language-system").isSelected, "System is the default language")
  }

  /// One tap on a language row switches the sheet, and the old footnote about
  /// separate editions is gone in both languages. Ends back on System, so no
  /// later launch inherits Vietnamese.
  @MainActor
  func testSwitchingLanguage() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    assertNoEditionsFootnote(app)
    openPage(app, "settings-row-language", expect: "settings-language-system")
    assertNoEditionsFootnote(app)
    let vi = element(app, "settings-language-vi")
    XCTAssertTrue(vi.waitForExistence(timeout: 10), "Tiếng Việt row")
    vi.tap()
    // Read everything first and assert after switching back: a failed
    // assertion stops the test, and Vietnamese would stay saved.
    let switched = app.navigationBars["Ngôn ngữ"].waitForExistence(timeout: 10)
    let viChecked = element(app, "settings-language-vi").isSelected
    let systemChecked = element(app, "settings-language-system").isSelected
    let footnoteVi = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "hai bản riêng")).firstMatch.exists
    capture(app, "settings-language-switched-vi")

    element(app, "settings-language-system").tap()
    let back = app.navigationBars["Language"].waitForExistence(timeout: 10)

    XCTAssertTrue(switched, "one tap on Tiếng Việt turns the sheet Vietnamese")
    XCTAssertTrue(viChecked, "Tiếng Việt is checked")
    XCTAssertFalse(systemChecked, "System is no longer checked")
    XCTAssertFalse(footnoteVi, "no Vietnamese footnote about separate editions")
    XCTAssertTrue(back, "System puts the sheet back in English")
    XCTAssertTrue(element(app, "settings-language-system").isSelected, "back on System")
  }

  /// A language chosen in Settings reaches the tab bar behind the sheet, not only the sheet.
  /// Ends back on System, so no later launch inherits Vietnamese.
  @MainActor
  func testLanguageSwitchReachesTheTabs() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    openPage(app, "settings-row-language", expect: "settings-language-system")
    let vi = element(app, "settings-language-vi")
    XCTAssertTrue(vi.waitForExistence(timeout: 10), "Tiếng Việt row")
    vi.tap()
    let switched = app.navigationBars["Ngôn ngữ"].waitForExistence(timeout: 10)
    app.buttons.matching(identifier: "settings-done").firstMatch.tap()
    let tabs = ["Hôm nay", "Feed", "Lưu trữ", "Tìm kiếm"]
    let shown = tabs.map { app.tabBars.buttons[$0].waitForExistence(timeout: 10) }
    let stayedEnglish = ["Today", "Archive", "Search"].filter { app.tabBars.buttons[$0].exists }
    capture(app, "settings-language-tabs-vi")

    app.buttons.matching(identifier: "settings-button").firstMatch.tap()
    // The sheet opens on its root again.
    let languageRow = element(app, "settings-row-language")
    if languageRow.waitForExistence(timeout: 10) { languageRow.tap() }
    let system = element(app, "settings-language-system")
    if system.waitForExistence(timeout: 10) { system.tap() }
    let back = app.navigationBars["Language"].waitForExistence(timeout: 10)
    app.buttons.matching(identifier: "settings-done").firstMatch.tap()
    let tabsBack = app.tabBars.buttons["Today"].waitForExistence(timeout: 10)

    XCTAssertTrue(switched, "one tap on Tiếng Việt turns the sheet Vietnamese")
    XCTAssertEqual(shown, [true, true, true, true], "the tabs \(tabs) all read Vietnamese after Done")
    XCTAssertEqual(stayedEnglish, [], "English tab names left behind")
    XCTAssertTrue(back, "System puts the sheet back in English")
    XCTAssertTrue(tabsBack, "System puts the tabs back in English")
  }

  /// Text size and "match iPhone" are one row: following the iPhone shows no
  /// slider, a fixed size shows the slider right under the switch.
  @MainActor
  func testTextSizeIsOneRow() {
    let following = launch(language: "en", locale: "en_US")
    assertSettings(following)
    openPage(following, "settings-row-display", expect: "settings-appearance-system")
    scroll(following, to: "settings-text-system")
    XCTAssertTrue(element(following, "settings-text-system").exists, "match iPhone switch")
    XCTAssertFalse(element(following, "settings-text-size").exists, "no slider while following the iPhone")
    capture(following, "settings-text-system-en")
    following.terminate()

    let fixed = launch(language: "en", locale: "en_US", prefs: #"{"textSize":"medium"}"#)
    assertSettings(fixed)
    openPage(fixed, "settings-row-display", expect: "settings-appearance-system")
    scroll(fixed, to: "settings-text-size")
    let match = element(fixed, "settings-text-system")
    let slider = element(fixed, "settings-text-size")
    XCTAssertTrue(match.exists, "the switch stays beside the title")
    XCTAssertGreaterThan(slider.frame.minY, match.frame.minY, "the slider sits below the switch")
    XCTAssertLessThan(slider.frame.minY - match.frame.maxY, 60, "the slider is in the same row, not a later one")
    XCTAssertTrue(fixed.staticTexts["Text size"].exists, "one title: Text size")
    XCTAssertFalse(fixed.staticTexts["Match iPhone text size"].exists, "the separate toggle row is gone")
    capture(fixed, "settings-text-size-en")
  }

  /// A preset card selects and sets several choices at once, changing one
  /// choice after it shows "Custom", and Reset puts the default back.
  @MainActor
  func testPickingAPresetAndResetting() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    XCTAssertTrue(element(app, "settings-preset-ios").isSelected, "iOS is the default style")
    element(app, "settings-preset-newspaper").tap()
    XCTAssertTrue(element(app, "settings-preset-newspaper").isSelected)
    XCTAssertFalse(element(app, "settings-preset-ios").isSelected)
    XCTAssertFalse(element(app, "settings-preset-custom").exists, "a preset is not Custom")
    capture(app, "settings-preset-newspaper-en")

    openPage(app, "settings-row-display", expect: "settings-appearance-cream")
    XCTAssertTrue(element(app, "settings-appearance-cream").isSelected, "Newspaper is cream paper")
    scroll(app, to: "settings-accent-violet")
    element(app, "settings-accent-violet").tap()
    XCTAssertTrue(element(app, "settings-accent-violet").isSelected)
    back(app, to: "settings-row-display")
    XCTAssertTrue(element(app, "settings-preset-custom").waitForExistence(timeout: 5), "one change after a preset is Custom")
    XCTAssertFalse(element(app, "settings-preset-newspaper").isSelected)

    scroll(app, to: "settings-reset")
    element(app, "settings-reset").tap()
    openPage(app, "settings-row-display", expect: "settings-appearance-system", up: false)
    // The form builds rows lazily: read each row while it is on screen.
    scroll(app, to: "settings-accent-violet")
    XCTAssertFalse(element(app, "settings-accent-violet").isSelected, "Reset clears the accent")
    back(app, to: "settings-row-display")
    scroll(app, to: "settings-preset-ios", up: false)
    XCTAssertTrue(element(app, "settings-preset-ios").isSelected, "Reset restores the iOS style")
  }

  /// The sheet itself in the E-ink and Night looks.
  @MainActor
  func testEinkSheetEnglish() {
    let app = launch(language: "en", locale: "en_US", prefs: TodayJourneyTests.einkPrefs)
    assertSettings(app)
    XCTAssertTrue(element(app, "settings-preset-eink").isSelected)
    capture(app, "settings-eink-en")
    openPage(app, "settings-row-layout", expect: "settings-layout")
    capture(app, "settings-eink-layout-en")
  }

  @MainActor
  func testNightSheetVietnamese() {
    let app = launch(language: "vi", locale: "vi_VN", prefs: TodayJourneyTests.nightPrefs)
    assertSettings(app)
    XCTAssertTrue(element(app, "settings-preset-night").isSelected)
    capture(app, "settings-night-vi")
  }

  // MARK: Helpers

  @MainActor
  @discardableResult
  private func launch(
    language: String, locale: String, prefs: String = "{}", settings: Bool = true
  ) -> XCUIApplication {
    let app = XCUIApplication()
    // The tab flag goes before the JSON prefs: placed after them, the Today
    // captures opened on the Feed.
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-aidr.ui.tab", "today",
      "-aidr.notify.enabled", "YES",
      "-aidr.ui.notifyAuth", "authorized",
      "-aidr.ui.prefs", prefs,
    ]
    if settings { app.launchArguments += ["-aidr.ui.settings", "YES"] }
    app.launch()
    return app
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

  /// The sheet's structure, not its words: the rows a reader needs are all there.
  @MainActor
  private func assertSettings(_ app: XCUIApplication) {
    guard element(app, "settings-preset-ios").waitForExistence(timeout: 45) else {
      capture(app, "failure-settings")
      let tree = XCTAttachment(string: app.debugDescription)
      tree.name = "failure-tree-settings"
      tree.lifetime = .keepAlways
      add(tree)
      XCTFail("the Settings sheet never appeared")
      return
    }
    // Only what fits above the fold: the form builds the rest as it scrolls.
    XCTAssertTrue(element(app, "settings-done").exists, "Done button")
    for preset in ["ios", "newspaper", "eink", "night"] {
      XCTAssertTrue(element(app, "settings-preset-\(preset)").exists, "\(preset) preset card")
    }
    // Let the screen behind the sheet settle, then the sheet's own animation.
    Thread.sleep(forTimeInterval: 2)
  }

  @MainActor
  private func assertNoEditionsFootnote(_ app: XCUIApplication) {
    for phrase in ["separate editions", "hai bản riêng"] {
      let footnote = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", phrase)).firstMatch
      XCTAssertFalse(footnote.exists, "no footnote: \(phrase)")
    }
  }

  /// Scrolls the root to a row, taps it and waits for one row of its page.
  /// Not `Driver.tap`: it drags a row near the top down, which pulls the sheet closed.
  @MainActor
  private func openPage(_ app: XCUIApplication, _ row: String, expect id: String, up: Bool = true) {
    scroll(app, to: row, up: up)
    element(app, row).tap()
    if !element(app, id).waitForExistence(timeout: 10) {
      failWithScreen(app, "settings-open-\(row)", "\(row) did not open its page")
    }
  }

  /// Back to the root, to the row the page was opened from.
  @MainActor
  private func back(_ app: XCUIApplication, to row: String) {
    app.navigationBars.buttons.element(boundBy: 0).tap()
    XCTAssertTrue(element(app, row).waitForExistence(timeout: 10), "back on the Settings sheet")
  }

  /// Drags in short steps until the row is on screen, and stops there. The form
  /// builds rows lazily, so a row off screen may not exist yet. A full swipe
  /// down at the top of the form would pull the sheet closed.
  @MainActor
  private func scroll(_ app: XCUIApplication, to id: String, up: Bool = true) {
    let row = element(app, id)
    let window = app.windows.firstMatch
    for _ in 0..<40 where !(row.exists && row.isHittable) {
      let from = up ? 0.7 : 0.35
      let to = up ? 0.45 : 0.6
      window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: from))
        .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: to)))
      Thread.sleep(forTimeInterval: 0.4)
    }
    if !row.exists { failWithScreen(app, "settings-scroll-\(id)", "\(id) never scrolled into view") }
    Thread.sleep(forTimeInterval: 1)
  }

  /// Privacy is a sub-page. Signed out (CI never signs in) it holds the policy
  /// and no Delete account row.
  @MainActor
  private func openPrivacy(_ app: XCUIApplication, language: String) {
    openPage(app, "settings-privacy", expect: "settings-privacy-policy")
    XCTAssertTrue(element(app, "settings-analytics-toggle").exists, "usage switch")
    XCTAssertFalse(element(app, "settings-account-delete").exists, "signed out: no Delete account")
    capture(app, "settings-privacy-\(language)")
    back(app, to: "settings-privacy")
  }

  @MainActor
  private func settleToday(_ app: XCUIApplication) {
    XCTAssertTrue(element(app, "day-header").waitForExistence(timeout: 45), "the launch did not land on Today")
    _ = element(app, "digest-row-1").waitForExistence(timeout: 45)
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
