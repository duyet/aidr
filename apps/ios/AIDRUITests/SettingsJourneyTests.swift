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
    openMore(app)
    scroll(app, to: "settings-layout")
    capture(app, "settings-layout-vi")
    scroll(app, to: "settings-notify-time")
    // The test button sits below the per-kind switches: the form builds it
    // only once it scrolls near the screen.
    scroll(app, to: "settings-test-button")
    XCTAssertTrue(element(app, "settings-test-button").exists, "test notification button")
    capture(app, "settings-notify-vi")
    scroll(app, to: "settings-delete-account")
    XCTAssertEqual(element(app, "settings-delete-account").label, "Xoá tài khoản aidr.today", "account deletion row")
    scroll(app, to: "settings-version")
    capture(app, "settings-links-vi")
    openDeleteAccount(app, language: "vi")
  }

  @MainActor
  func testSettingsEnglish() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    capture(app, "settings-main-en")
    openMore(app)
    scroll(app, to: "settings-layout")
    capture(app, "settings-layout-en")
    scroll(app, to: "settings-cache-clear")
    XCTAssertTrue(element(app, "settings-cache-size").exists, "stored size row")
    XCTAssertTrue(element(app, "settings-cache-checked").exists, "last checked row")
    capture(app, "settings-storage-en")
    let checkedBefore = element(app, "settings-cache-checked").label
    scroll(app, to: "settings-delete-account")
    XCTAssertEqual(element(app, "settings-delete-account").label, "Delete aidr.today account", "account deletion row")
    scroll(app, to: "settings-version")
    capture(app, "settings-links-en")
    openDeleteAccount(app, language: "en")
    scroll(app, to: "settings-cache-clear")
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
    scroll(app, to: "settings-cache-size", up: false)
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

  /// Language is the first section of the sheet, above the preset cards: three
  /// rows, System, Tiếng Việt and English, with a check on the chosen one.
  @MainActor
  func testLanguageIsTheFirstSection() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    let system = element(app, "settings-language-system")
    XCTAssertTrue(system.waitForExistence(timeout: 10), "language rows")
    for id in ["settings-language-vi", "settings-language-en"] {
      XCTAssertTrue(element(app, id).exists, id)
    }
    XCTAssertTrue(system.isSelected, "System is the default language")
    XCTAssertLessThan(
      element(app, "settings-language-en").frame.minY, element(app, "settings-preset-ios").frame.minY,
      "language sits above the preset cards")
    capture(app, "settings-language-first-en")
  }

  /// One tap on a language row switches the sheet, and the old footnote about
  /// separate editions is gone in both languages. Ends back on System, so no
  /// later launch inherits Vietnamese.
  @MainActor
  func testSwitchingLanguage() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    assertNoEditionsFootnote(app)
    let vi = element(app, "settings-language-vi")
    XCTAssertTrue(vi.waitForExistence(timeout: 10), "Tiếng Việt row")
    vi.tap()
    // Read everything first and assert after switching back: a failed
    // assertion stops the test, and Vietnamese would stay saved.
    let switched = app.staticTexts["Cài đặt"].firstMatch.waitForExistence(timeout: 10)
    let viChecked = element(app, "settings-language-vi").isSelected
    let systemChecked = element(app, "settings-language-system").isSelected
    let footnoteVi = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "hai bản riêng")).firstMatch.exists
    capture(app, "settings-language-switched-vi")

    element(app, "settings-language-system").tap()
    let back = app.staticTexts["Settings"].firstMatch.waitForExistence(timeout: 10)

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
    let vi = element(app, "settings-language-vi")
    XCTAssertTrue(vi.waitForExistence(timeout: 10), "Tiếng Việt row")
    vi.tap()
    let switched = app.staticTexts["Cài đặt"].firstMatch.waitForExistence(timeout: 10)
    app.buttons.matching(identifier: "settings-done").firstMatch.tap()
    let tabs = ["Hôm nay", "Feed", "Tuần", "Lịch"]
    let shown = tabs.map { app.tabBars.buttons[$0].waitForExistence(timeout: 10) }
    let stayedEnglish = ["Today", "Weeks", "Calendar"].filter { app.tabBars.buttons[$0].exists }
    capture(app, "settings-language-tabs-vi")

    app.buttons.matching(identifier: "settings-button").firstMatch.tap()
    let system = element(app, "settings-language-system")
    if system.waitForExistence(timeout: 10) { system.tap() }
    let back = app.staticTexts["Settings"].firstMatch.waitForExistence(timeout: 10)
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
    scroll(following, to: "settings-text-system")
    XCTAssertTrue(element(following, "settings-text-system").exists, "match iPhone switch")
    XCTAssertFalse(element(following, "settings-text-size").exists, "no slider while following the iPhone")
    capture(following, "settings-text-system-en")
    following.terminate()

    let fixed = launch(language: "en", locale: "en_US", prefs: #"{"textSize":"medium"}"#)
    assertSettings(fixed)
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

    openMore(app)
    scroll(app, to: "settings-appearance-cream")
    XCTAssertTrue(element(app, "settings-appearance-cream").isSelected, "Newspaper is cream paper")
    Driver.tap(app, element(app, "settings-accent-violet"))
    XCTAssertTrue(element(app, "settings-accent-violet").isSelected)
    // The top of the sheet: language, then the style header that says Custom.
    scroll(app, to: "settings-language-system", up: false)
    XCTAssertTrue(element(app, "settings-preset-custom").waitForExistence(timeout: 5), "one change after a preset is Custom")
    XCTAssertFalse(element(app, "settings-preset-newspaper").isSelected)

    scroll(app, to: "settings-reset")
    element(app, "settings-reset").tap()
    // The form builds rows lazily: read each row while it is on screen.
    scroll(app, to: "settings-accent-violet", up: false)
    XCTAssertFalse(element(app, "settings-accent-violet").isSelected, "Reset clears the accent")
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
    openMore(app)
    scroll(app, to: "settings-layout")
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

  @MainActor
  private func openMore(_ app: XCUIApplication) {
    scroll(app, to: "settings-more")
    element(app, "settings-more").tap()
  }

  /// Swipes until the row is on screen. The form builds rows lazily, so a row
  /// off screen may not exist yet.
  @MainActor
  private func scroll(_ app: XCUIApplication, to id: String, up: Bool = true) {
    let row = element(app, id)
    let scroller = app.sheets.firstMatch.exists ? app.sheets.firstMatch : app
    for _ in 0..<12 where !(row.exists && row.isHittable) {
      if up { scroller.swipeUp() } else { scroller.swipeDown() }
    }
    if !row.exists { failWithScreen(app, "settings-scroll-\(id)", "\(id) never scrolled into view") }
    Thread.sleep(forTimeInterval: 1)
  }

  /// The Delete account row, then the page it opens in Safari, then back to the sheet.
  @MainActor
  private func openDeleteAccount(_ app: XCUIApplication, language: String) {
    scroll(app, to: "settings-delete-account")
    capture(app, "settings-delete-row-\(language)")
    let row = element(app, "settings-delete-account")
    row.tap()
    XCTAssertTrue(Driver.poll(timeout: 15) { !row.isHittable }, "the account page did not open")
    captureSafari(app, "settings-delete-safari-\(language)")
    let done = app.buttons.matching(NSPredicate(format: "(label IN {'Done', 'Xong'} OR identifier == 'DoneButton') AND identifier != 'settings-done'")).firstMatch
    if done.waitForExistence(timeout: 10) { done.tap() }
    if !Driver.poll(timeout: 10, { row.isHittable }) {
      let note = XCTAttachment(string: "The account page did not close with Done.")
      note.name = "settings-delete-safari-\(language)-not-closed"
      note.lifetime = .keepAlways
      add(note)
    }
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
