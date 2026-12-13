import XCTest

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

  // iOS moves a toolbar item that does not fit into "More". The longest topic names, the largest fixed text size and
  // the largest system text size must all leave the topic button, Settings and the logo menu in the bar.
  @MainActor
  func testTopicButtonStaysInTheBarWithTheLongestTopicName() {
    let cases: [(name: String, lang: String, locale: String, title: String, prefs: String, system: [String])] = [
      ("en-energy", "en", "en_US", "Data centers & energy", #"{"onlyMyTopics":true,"interests":["energy"]}"#, []),
      (
        "vi-geopolitics-xxxl", "vi", "vi_VN", "Trung Quốc, địa chính trị",
        #"{"onlyMyTopics":true,"interests":["geopolitics"],"textSize":"xxxLarge"}"#, []
      ),
      (
        "vi-geopolitics-ax5", "vi", "vi_VN", "Trung Quốc, địa chính trị",
        #"{"onlyMyTopics":true,"interests":["geopolitics"]}"#,
        ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
      ),
    ]
    for test in cases {
      let name = test.name
      let app = launch(language: test.lang, locale: test.locale, prefs: Self.plist(test.prefs), arguments: test.system)
      assertDigest(app)
      let topic = app.buttons["topic-menu"].firstMatch
      guard topic.waitForExistence(timeout: 20) else {
        failWithScreen(app, "topic-button-\(name)", "\(name): the topic button is gone from the bar")
        app.terminate()
        continue
      }
      XCTAssertEqual(topic.label, test.title, "\(name): the label keeps the whole topic name")
      for id in ["topic-menu", "settings-button", "timeline-menu"] {
        XCTAssertTrue(app.buttons[id].firstMatch.isHittable, "\(name): \(id) is not in the bar")
      }
      XCTAssertFalse(app.buttons["OverflowBarButtonItem"].exists, "\(name): the bar moved an item into More")
      let window = app.windows.firstMatch.frame
      XCTAssertLessThanOrEqual(topic.frame.maxX, window.maxX, "\(name): the button runs off the screen")
      // The simulator is wider than the narrowest iPhone (375 pt). The free room between the logo menu and the topic
      // button must be at least what a 375 pt screen takes away, or the button would not fit there.
      let free = topic.frame.minX - app.buttons["timeline-menu"].firstMatch.frame.maxX
      XCTAssertGreaterThanOrEqual(free, window.width - 375 + 8, "\(name): no room for the bar on a 375 pt iPhone")
      capture(app, "today-topic-button-\(name)")
      topic.tap()
      XCTAssertTrue(
        element(app, "topic-sheet").waitForExistence(timeout: 10), "\(name): the button opens the topic sheet")
      app.terminate()
    }
  }

  @MainActor
  func testTodayDarkMode() {
    let app = launch(language: "en", locale: "en_US", prefs: Self.darkPrefs)
    assertDigest(app)
    capture(app, "today-dark-top-en")
    showRanked(app)
    capture(app, "today-dark-ranked-en")
  }

  @MainActor
  func testMainScreensAtLargeTextEnglish() {
    mainScreensAtLargeText(language: "en", locale: "en_US", labels: ("Today", "Feed", "Search"))
  }

  @MainActor
  func testMainScreensAtLargeTextVietnamese() {
    mainScreensAtLargeText(language: "vi", locale: "vi_VN", labels: ("Hôm nay", "Feed", "Tìm kiếm"))
  }

  @MainActor
  private func mainScreensAtLargeText(language: String, locale: String, labels: (today: String, feed: String, search: String)) {
    for appearance in ["light", "dark"] {
      let tag = "\(appearance)-xxl-\(language)"
      let app = launch(
        language: language, locale: locale,
        prefs: Self.plist(#"{"appearance":"\#(appearance)","textSize":"xxLarge"}"#))
      assertDigest(app)
      capture(app, "today-\(tag)")
      row(app, 1).tap()
      if element(app, "story-screen").waitForExistence(timeout: 15) {
        capture(app, "story-\(tag)")
        Driver.back(app)
      } else {
        XCTFail("digest row 1 did not open a story (\(tag))")
      }
      Driver.openTab(app, labels.feed)
      Thread.sleep(forTimeInterval: 2)
      capture(app, "feed-\(tag)")
      Driver.openSearch(app, label: labels.search)
      Thread.sleep(forTimeInterval: 1.5)
      capture(app, "search-\(tag)")
      Driver.openTab(app, labels.today)
      let aa = app.buttons["settings-button"]
      XCTAssertTrue(aa.waitForExistence(timeout: 20), "settings button (\(tag))")
      aa.tap()
      Thread.sleep(forTimeInterval: 1.5)
      capture(app, "settings-\(tag)")
      app.terminate()
    }
  }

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

  @MainActor
  func testOfflineRelaunchPaintsFromCache() {
    let online = launch(language: "en", locale: "en_US")
    assertDigest(online)
    Thread.sleep(forTimeInterval: 6)
    let shown = (1...3).filter { isClear(row(online, $0), in: online) }
    XCTAssertFalse(shown.isEmpty, "no digest row of the first three is fully on screen online")
    let prints = shown.map { Driver.thumbprint(row(online, $0).screenshot()) }
    online.terminate()

    let offline = XCUIApplication()
    offline.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.ui.tab", "today"]
    offline.launchEnvironment["AIDR_OFFLINE"] = "1"
    offline.launch()
    XCTAssertTrue(row(offline, 1).waitForExistence(timeout: 5), "cached digest did not paint")
    XCTAssertTrue(element(offline, "offline-note").waitForExistence(timeout: 30))
    var compared = 0
    for (rank, before) in zip(shown, prints) {
      let target = row(offline, rank)
      guard target.waitForExistence(timeout: 5), isClear(target, in: offline) else { continue }
      compared += 1
      var gap = 1.0
      let painted = Driver.poll(timeout: 20) {
        gap = Driver.gap(before, Driver.thumbprint(target.screenshot()))
        return gap < 0.03
      }
      XCTAssertTrue(painted, "row \(rank) painted differently offline than online (gap \(gap))")
    }
    XCTAssertGreaterThan(compared, 0, "no digest row sat clear of the header and tab bar offline to compare with online")
    capture(offline, "today-offline")
    Driver.openSearch(offline)
    let searchNote = element(offline, "search-offline-note")
    XCTAssertTrue(searchNote.waitForExistence(timeout: 10), "Search shows the offline line")
    XCTAssertTrue(searchNote.label.hasPrefix("Offline · Saved"), "one wording on every tab, got: \(searchNote.label)")
    capture(offline, "search-offline")
  }

  // MARK: Journey

  @MainActor
  private func journey(_ app: XCUIApplication, lang: String) {
    XCTAssertTrue(element(app, "day-header").exists, "day header")
    XCTAssertTrue(app.buttons["topic-menu"].exists, "topic menu")
    XCTAssertTrue(element(app, "brief-header").exists, "The brief header under the lead")
    XCTAssertFalse(element(app, "ranked-header").exists, "the brief shows no ranked list under it")
    capture(app, "today-top-\(lang)")

    let shown = Driver.digestLabels(app).count
    XCTAssertLessThanOrEqual(shown, 8, "digest starts at 8 rows")
    let more = element(app, "digest-more")
    scroll(app, until: "digest-more", fraction: 0.8)
    XCTAssertTrue(more.exists, "Show more")
    more.tap()
    XCTAssertTrue(Driver.poll(timeout: 20) { Driver.digestLabels(app).count > shown }, "digest grows past 8 rows")

    scroll(app, until: "more-header", fraction: 0.8)
    XCTAssertTrue(element(app, "more-row-1").waitForExistence(timeout: 10), "rest of the day")
    capture(app, "today-more-\(lang)")
    scroll(app, until: "digest-row-1", up: true)

    showRanked(app)
    XCTAssertTrue(element(app, "ranked-row-1").waitForExistence(timeout: 20), "ranked list")
    Thread.sleep(forTimeInterval: 3)  // thumbnails
    capture(app, "today-ranked-\(lang)")

    let chip = openMenu(app, item: "identifier BEGINSWITH 'chip-' AND identifier != 'chip-all'")
    XCTAssertTrue(chip.waitForExistence(timeout: 5), "topic item")
    capture(app, "today-topic-sheet-\(lang)")
    chip.tap()
    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)
    Thread.sleep(forTimeInterval: 1)
    capture(app, "today-chip-\(lang)")
    openMenu(app, item: "identifier == 'chip-all'").tap()
    Driver.closeTopicSheet(app)

    let tagItem = openMenu(app, item: "identifier BEGINSWITH 'tag-'")
    if tagItem.waitForExistence(timeout: 3) {
      Driver.tap(app, tagItem)
      Thread.sleep(forTimeInterval: 1)
      capture(app, "today-tag-\(lang)")
      openMenu(app, item: "identifier == 'chip-all'").tap()
    }
    Driver.closeTopicSheet(app)

    openMenu(app, item: "identifier == 'today-mode-brief'")
    XCTAssertFalse(element(app, "digest-view-rows3").exists, "no digest view choice")
    XCTAssertFalse(element(app, "digest-menu").exists, "the digest menu is the topic menu now")
    let brief = element(app, "today-mode-brief")
    XCTAssertTrue(brief.waitForExistence(timeout: 5), "Show: the brief")
    brief.tap()
    XCTAssertTrue(row(app, 1).waitForExistence(timeout: 10), "digest after the switch")
    let count = openMenu(app, item: "identifier == 'digest-count-16'")
    XCTAssertTrue(count.waitForExistence(timeout: 5), "Count: the whole brief")
    count.tap()
    XCTAssertTrue(row(app, 1).waitForExistence(timeout: 10), "digest after the count")
    Thread.sleep(forTimeInterval: 3)
    capture(app, "today-digest-count-\(lang)")

    Driver.openSearch(app, label: lang == "vi" ? "Tìm kiếm" : "Search")
    let field = app.searchFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 10), "search field")
    field.tap()
    field.typeText("ai")
    XCTAssertTrue(element(app, "search-result-1").waitForExistence(timeout: 10), "search results")
    field.typeText("\n")
    XCTAssertTrue(Driver.poll(timeout: 5) { app.keyboards.count == 0 }, "the keyboard stayed up")
    XCTAssertTrue(element(app, "search-result-1").exists, "results left with the keyboard")
    Thread.sleep(forTimeInterval: 1)
    capture(app, "today-search-\(lang)")
  }

  @MainActor
  @discardableResult
  private func openMenu(_ app: XCUIApplication, item predicate: String) -> XCUIElement {
    Driver.openTopicSheet(app)
    return app.buttons.matching(NSPredicate(format: predicate)).firstMatch
  }

  @MainActor
  private func showRanked(_ app: XCUIApplication) {
    let item = openMenu(app, item: "identifier == 'today-mode-ranked'")
    XCTAssertTrue(item.waitForExistence(timeout: 5), "Show: all stories")
    item.tap()
    XCTAssertTrue(element(app, "ranked-header").waitForExistence(timeout: 10), "ranked header")
  }

  // MARK: Helpers

  static let defaultPrefs = "<7b7d>"
  static let darkPrefs = "<7b22617070656172616e6365223a226461726b227d>"

  static let newspaperPrefs = #"{"appearance":"cream","bodyFont":"serif","headFont":"serif","accent":"rose","highlight":"one","layout":"newspaper"}"#
  static let einkPrefs = #"{"appearance":"eink","bodyFont":"sans","headFont":"sans","textSize":"xLarge","highlight":"none","layout":"comfortable"}"#
  static let nightPrefs = #"{"appearance":"night","bodyFont":"sans","headFont":"sans","highlight":"one","layout":"comfortable"}"#

  static func plist(_ json: String) -> String {
    "<" + json.utf8.map { String(format: "%02x", $0) }.joined() + ">"
  }

  @MainActor
  private func launch(
    language: String, locale: String, prefs: String = TodayJourneyTests.defaultPrefs, arguments: [String] = []
  ) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments =
      [
        "-AppleLanguages", "(\(language))", "-AppleLocale", locale, "-aidr.prefs", prefs, "-aidr.ui.tab", "today",
      ] + arguments
    app.launch()
    return app
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

  @MainActor
  private func isClear(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
    guard element.exists else { return false }
    let tabBar = app.tabBars.firstMatch
    let bottom = tabBar.exists ? tabBar.frame.minY : app.windows.firstMatch.frame.maxY
    return element.frame.minY >= 110 && element.frame.maxY <= bottom
  }

  @MainActor
  private func row(_ app: XCUIApplication, _ rank: Int) -> XCUIElement {
    element(app, "digest-row-\(rank)")
  }

  @MainActor
  private func scroll(_ app: XCUIApplication, until id: String, up: Bool = false, fraction: Double = 0.6) {
    let target = element(app, id)
    let window = app.windows.firstMatch
    let height = window.frame.height
    for _ in 0..<30 {
      if target.exists, target.frame.minY > 110, up || target.frame.minY < height * fraction { return }
      let back = up || (target.exists && target.frame.minY <= 110)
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
