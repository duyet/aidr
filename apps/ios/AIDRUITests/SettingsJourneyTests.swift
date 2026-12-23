import XCTest

final class SettingsJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testSettingsVietnamese() {
    let app = launch(language: "vi", locale: "vi_VN")
    assertSettings(app)
    capture(app, "settings-main-vi")
    openPage(app, "settings-row-look", expect: "settings-text-preview")
    capture(app, "settings-look-vi")
    scroll(app, to: "settings-bilingual")
    capture(app, "settings-look-end-vi")
    back(app, to: "settings-row-look")
    openPage(app, "settings-row-widgets", expect: "settings-open-share")
    capture(app, "settings-widgets-vi")
    back(app, to: "settings-row-widgets")
    openPage(app, "settings-row-notifications", expect: "settings-notify-time")
    capture(app, "settings-notify-day-vi")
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
    openPage(app, "settings-row-look", expect: "settings-text-preview")
    capture(app, "settings-look-en")
    back(app, to: "settings-row-look")
    openPage(app, "settings-row-notifications", expect: "settings-notify-time")
    capture(app, "settings-notify-day-en")
    back(app, to: "settings-row-notifications")
    openPage(app, "settings-row-about", expect: "settings-version")
    XCTAssertTrue(element(app, "settings-mark-credits").exists, "source mark credit line")
    capture(app, "settings-links-en")
    back(app, to: "settings-row-about")
    openPrivacy(app, language: "en")
    openPage(app, "settings-row-storage", expect: "settings-cache-clear", up: false)
    XCTAssertTrue(element(app, "settings-cache-size").exists, "stored size row")
    XCTAssertTrue(element(app, "settings-cache-checked").exists, "last checked row")
    capture(app, "settings-storage-en")
    let checkedBefore = element(app, "settings-cache-checked").label
    Driver.tap(app, element(app, "settings-cache-clear"))
    let confirm = app.buttons.matching(NSPredicate(format: "label == 'Clear cache' AND identifier != 'settings-cache-clear'"))
    XCTAssertTrue(confirm.firstMatch.waitForExistence(timeout: 5), "clearing asks first")
    capture(app, "settings-storage-confirm-en")
    confirm.firstMatch.tap()
    let checked = element(app, "settings-cache-checked")
    expectation(for: NSPredicate(format: "label != %@", checkedBefore), evaluatedWith: checked)
    waitForExpectations(timeout: 10)
    capture(app, "settings-storage-cleared-en")
  }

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

  @MainActor
  func testPickingAPresetAndResetting() {
    let app = launch(language: "en", locale: "en_US")
    assertSettings(app)
    XCTAssertTrue(element(app, "settings-preset-ios").isSelected, "iOS is the default style")
    element(app, "settings-preset-newspaper").tap()
    XCTAssertTrue(element(app, "settings-preset-newspaper").isSelected)
    XCTAssertFalse(element(app, "settings-preset-ios").isSelected)
    capture(app, "settings-preset-newspaper-en")

    openPage(app, "settings-row-look", expect: "settings-appearance-cream")
    XCTAssertFalse(element(app, "settings-preset-custom").exists, "a preset is not Custom")
    XCTAssertTrue(element(app, "settings-appearance-cream").isSelected, "Newspaper is cream paper")
    scroll(app, to: "settings-accent-violet")
    element(app, "settings-accent-violet").tap()
    XCTAssertTrue(element(app, "settings-accent-violet").isSelected)
    scroll(app, to: "settings-preset-custom", up: false)
    XCTAssertTrue(element(app, "settings-preset-custom").exists, "one change after a preset is Custom")
    back(app, to: "settings-row-look")
    XCTAssertFalse(element(app, "settings-preset-newspaper").isSelected)

    scroll(app, to: "settings-reset")
    element(app, "settings-reset").tap()
    let confirm = app.buttons["Reset"].firstMatch
    XCTAssertTrue(confirm.waitForExistence(timeout: 5), "Reset asks first")
    capture(app, "settings-reset-confirm-en")
    confirm.tap()
    openPage(app, "settings-row-look", expect: "settings-appearance-system", up: false)
    scroll(app, to: "settings-accent-violet")
    XCTAssertFalse(element(app, "settings-accent-violet").isSelected, "Reset clears the accent")
    back(app, to: "settings-row-look")
    scroll(app, to: "settings-preset-ios", up: false)
    XCTAssertTrue(element(app, "settings-preset-ios").isSelected, "Reset restores the iOS style")
  }

  // MARK: Helpers

  @MainActor
  @discardableResult
  private func launch(language: String, locale: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-aidr.ui.tab", "today",
      "-aidr.notify.enabled", "YES",
      "-aidr.ui.notifyAuth", "authorized",
      "-aidr.ui.prefs", "{}",
      "-aidr.ui.settings", "YES",
    ]
    app.launch()
    return app
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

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
    XCTAssertTrue(element(app, "settings-done").exists, "Done button")
    for preset in ["ios", "newspaper", "eink", "night"] {
      XCTAssertTrue(element(app, "settings-preset-\(preset)").exists, "\(preset) preset card")
    }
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
  private func openPage(_ app: XCUIApplication, _ row: String, expect id: String, up: Bool = true) {
    scroll(app, to: row, up: up)
    element(app, row).tap()
    if !element(app, id).waitForExistence(timeout: 10) {
      failWithScreen(app, "settings-open-\(row)", "\(row) did not open its page")
    }
  }

  @MainActor
  private func back(_ app: XCUIApplication, to row: String) {
    app.navigationBars.buttons.element(boundBy: 0).tap()
    XCTAssertTrue(element(app, row).waitForExistence(timeout: 10), "back on the Settings sheet")
  }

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

  @MainActor
  private func openPrivacy(_ app: XCUIApplication, language: String) {
    openPage(app, "settings-privacy", expect: "settings-privacy-policy")
    XCTAssertTrue(element(app, "settings-analytics-toggle").exists, "usage switch")
    XCTAssertFalse(element(app, "settings-account-delete").exists, "signed out: no Delete account")
    capture(app, "settings-privacy-\(language)")
    back(app, to: "settings-privacy")
  }

  @MainActor
  private func capture(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
