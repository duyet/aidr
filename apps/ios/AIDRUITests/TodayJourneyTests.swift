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
    scroll(app, until: "ranked-header", fraction: 0.92)
    capture(app, "today-dark-ranked-en")
  }

  /// Reader prefs reach the list: newspaper layout (lead card, serif headline,
  /// summaries) with both languages, and comfortable with one highlight color.
  @MainActor
  func testTodayLayoutsFollowReaderPrefs() {
    let newspaper = launch(language: "vi", locale: "vi_VN", prefs: "<7b226c61796f7574223a226e6577737061706572222c2273756d6d6172696573223a747275652c2262696c696e6775616c223a747275652c2264696765737456696577223a22696d616765227d>")
    assertDigest(newspaper)
    scroll(newspaper, until: "ranked-header", fraction: 0.92)
    XCTAssertTrue(element(newspaper, "ranked-row-1").waitForExistence(timeout: 20))
    Thread.sleep(forTimeInterval: 3)
    capture(newspaper, "today-newspaper-vi")
    newspaper.terminate()

    let comfortable = launch(language: "en", locale: "en_US", prefs: "<7b226c61796f7574223a22636f6d666f727461626c65222c2273756d6d6172696573223a747275652c227468756d626e61696c73223a747275652c22686967686c69676874223a226f6e65222c22616363656e74223a22626c7565227d>")
    assertDigest(comfortable)
    scroll(comfortable, until: "ranked-header", fraction: 0.92)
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
    scroll(app, until: "ranked-header", fraction: 0.92)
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
    XCTAssertTrue(element(app, "chip-all").exists, "All chip")
    capture(app, "today-top-\(lang)")

    // Show more steps the digest from 8 rows to 12.
    XCTAssertFalse(row(app, 9).exists, "digest starts at 8 rows")
    let more = element(app, "digest-more")
    scroll(app, until: "digest-more", fraction: 0.8)
    XCTAssertTrue(more.exists, "Show more")
    more.tap()
    XCTAssertTrue(row(app, 9).waitForExistence(timeout: 20), "digest grows to 12 rows")

    // The ranked list.
    scroll(app, until: "ranked-header", fraction: 0.92)
    XCTAssertTrue(element(app, "ranked-row-1").waitForExistence(timeout: 20), "ranked list")
    Thread.sleep(forTimeInterval: 3)  // thumbnails
    capture(app, "today-ranked-\(lang)")

    // A category chip filters the list.
    scroll(app, until: "chip-all", up: true, fraction: 0.5)
    let chip = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'chip-' AND identifier != 'chip-all'")).firstMatch
    XCTAssertTrue(chip.waitForExistence(timeout: 5), "category chip")
    chip.tap()
    Thread.sleep(forTimeInterval: 1)
    capture(app, "today-chip-\(lang)")
    chip.tap()

    // A trending tag filters too (when today's stories match one).
    // Tags share the chips' row, after the categories: swipe it left to bring one on screen.
    let tagChip = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'tag-'")).firstMatch
    if tagChip.waitForExistence(timeout: 3) {
      let window = app.windows.firstMatch
      let rowY = element(app, "chip-all").frame.midY / window.frame.height
      // Tags sit in the same row as the categories. A tag left of the screen
      // needs a rightward drag; a leftward drag only reveals tags past the right edge.
      for _ in 0..<8 {
        let frame = tagChip.frame
        if frame.minX >= 8 && frame.maxX <= window.frame.width - 8 { break }
        let towardRight = frame.minX < 8
        let startX: CGFloat = towardRight ? 0.2 : 0.8
        let endX: CGFloat = towardRight ? 0.8 : 0.2
        let start = window.coordinate(withNormalizedOffset: CGVector(dx: startX, dy: rowY))
        let end = window.coordinate(withNormalizedOffset: CGVector(dx: endX, dy: rowY))
        start.press(forDuration: 0.05, thenDragTo: end)
      }
      XCTAssertTrue(tagChip.isHittable, "tag chip is on screen")
      tagChip.tap()
      Thread.sleep(forTimeInterval: 1)
      capture(app, "today-tag-\(lang)")
      tagChip.tap()
    }

    // The digest switch writes the preference, rebuilds the tree and lands
    // back on the digest with three lines a row. The switch lives in the
    // toolbar's digest menu, and thumbnails always show: no "With images" choice.
    let menu = app.buttons.matching(identifier: "digest-menu").firstMatch
    XCTAssertTrue(menu.waitForExistence(timeout: 5), "digest menu")
    menu.tap()
    let threeLines = element(app, "digest-view-rows3")
    XCTAssertTrue(threeLines.waitForExistence(timeout: 5), "digest view switch")
    XCTAssertTrue(element(app, "digest-view-rows2").exists, "2 lines choice")
    XCTAssertFalse(element(app, "digest-view-image").exists, "no with-images choice: thumbnails always show")
    threeLines.tap()
    XCTAssertTrue(row(app, 1).waitForExistence(timeout: 10), "digest after the switch")
    Thread.sleep(forTimeInterval: 3)
    capture(app, "today-digest-rows3-\(lang)")

    // Search over every loaded story.
    // The field is minimized to a toolbar button until it is tapped.
    var field = app.searchFields.firstMatch
    if !field.waitForExistence(timeout: 2) {
      let search = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'search' OR label CONTAINS[c] 'tìm'")).firstMatch
      XCTAssertTrue(search.waitForExistence(timeout: 5), "search button")
      search.tap()
      field = app.searchFields.firstMatch
    }
    XCTAssertTrue(field.waitForExistence(timeout: 5), "search field")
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

  // MARK: Helpers

  /// Reader prefs as plist data for the "aidr.prefs" key: {} (all defaults)
  /// or {"appearance":"dark"}. The simulator's own appearance is shared with
  /// the other journeys, and prefs a journey changes must not leak into the next.
  static let defaultPrefs = "<7b7d>"
  static let darkPrefs = "<7b22617070656172616e6365223a226461726b227d>"

  /// The look fields of each preset (ReaderPreset.apply), as the JSON the app saves.
  static let newspaperPrefs = #"{"appearance":"cream","bodyFont":"serif","headFont":"serif","accent":"rose","highlight":"one","layout":"newspaper"}"#
  static let einkPrefs = #"{"appearance":"eink","textSize":"xLarge","highlight":"none","layout":"comfortable"}"#
  static let nightPrefs = #"{"appearance":"night","highlight":"one","layout":"comfortable"}"#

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
