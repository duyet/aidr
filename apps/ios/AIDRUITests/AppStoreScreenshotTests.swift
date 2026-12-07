import XCTest

/// The App Store screenshots (apps/ios/AppStore/screenshots.md): eight shots per
/// language, read from the bundled fixture (`-AIDR_FIXTURE appstore`) with no
/// network. Attachments are named `<lang>-<NN>-<slug>`. The ios-screenshots
/// workflow runs this class on a 6.3 inch and a 6.9 inch iPhone with the
/// status bar set to 9:41 and drops the alpha channel; the per-push UI run skips it.
final class AppStoreScreenshotTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testEnglish() { shoot(language: "en", locale: "en_US", weeksTab: "Weeks", calendarTab: "Calendar") }

  @MainActor
  func testVietnamese() { shoot(language: "vi", locale: "vi_VN", weeksTab: "Tuần", calendarTab: "Lịch") }

  private static let dark = #"{"appearance":"dark"}"#
  /// Cream paper, New York (the serif face) and the violet accent.
  private static let customized = #"{"appearance":"cream","bodyFont":"serif","headFont":"serif","accent":"violet"}"#

  @MainActor
  private func shoot(language: String, locale: String, weeksTab: String, calendarTab: String) {
    // 02 Today, then 01 a story page of the Feed tab.
    var app = launch(language, locale)
    awaitToday(app)
    attachShot(app, "\(language)-02-today")
    Driver.openTab(app, "Feed")
    if !element(app, "brief-cover").waitForExistence(timeout: 10) { Driver.openTab(app, "Feed") }
    require(app, "brief-cover", "the brief cover")
    for _ in 0..<4 where !element(app, "brief-progress-story-1").exists {
      app.swipeUp()
      Thread.sleep(forTimeInterval: 1)
    }
    require(app, "brief-progress-story-1", "the brief's first story page")
    Thread.sleep(forTimeInterval: 3)
    attachShot(app, "\(language)-01-feed")
    app.terminate()

    // 03 The first story in dark mode. Its Read next rows load after the
    // story: wait for them, or the shot shows the header with nothing under it.
    app = launch(language, locale, prefs: Self.dark)
    awaitToday(app)
    openFirstStory(app)
    require(app, "read-next-1", "the first Read next row", timeout: 30)
    Thread.sleep(forTimeInterval: 1)
    attachShot(app, "\(language)-03-story")
    // After the shot: the row can be scrolled to and takes a tap.
    let readNext = element(app, "read-next-1")
    if !Driver.reveal(app, readNext) || !readNext.isHittable {
      failWithScreen(app, "read-next-\(language)", "the first Read next row does not reach the screen")
    }
    app.terminate()

    // 04 Share as image with a gradient background.
    app = launch(language, locale)
    awaitToday(app)
    openFirstStory(app)
    let menu = element(app, "story-share-menu")
    Driver.reveal(app, menu)
    menu.tap()
    require(app, "story-share-image", "Share as image in the menu")
    element(app, "story-share-image").tap()
    require(app, "share-preview", "the share composer")
    let gradient = app.buttons["share-bg-gradient-2"]
    if gradient.waitForExistence(timeout: 5) { gradient.tap() }
    annotateCard(app, language: language)
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "\(language)-04-share")
    app.terminate()

    // 05 The weekly edition cards.
    app = launch(language, locale)
    awaitToday(app)
    Driver.openTab(app, weeksTab)
    let weeks = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'weeks-row-'")).firstMatch
    // A tab tap can be dropped (run 47805668926 stayed on Today): tap once more.
    if !weeks.waitForExistence(timeout: 10) { Driver.openTab(app, weeksTab) }
    if !weeks.waitForExistence(timeout: 30) { failWithScreen(app, "weeks-\(language)", "the weekly edition cards never appeared") }
    Thread.sleep(forTimeInterval: 3)
    attachShot(app, "\(language)-05-weeks")
    app.terminate()

    // 07 The Aa sheet with the cream look, New York and violet.
    app = launch(language, locale, prefs: Self.customized, settings: true)
    require(app, "settings-done", "the Aa sheet")
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "\(language)-07-customize")
    app.terminate()

    // 08 Settings scrolled to Notifications, every switch on. The permission
    // is answered by the launch hook: the system alert is not part of the shot.
    app = launch(language, locale, settings: true, notifications: true)
    require(app, "settings-done", "the Settings sheet", timeout: 45)
    let toggle = element(app, "settings-notify-toggle")
    let header = app.staticTexts[language == "vi" ? "THÔNG BÁO" : "NOTIFICATIONS"]
    alignUnderBar(app, toggle)
    require(app, "settings-notify-weekly", "the notification switches")
    Thread.sleep(forTimeInterval: 2)
    requireUnderBar(app, toggle, header: header, name: "notifications-\(language)")
    attachShot(app, "\(language)-08-notifications")
    app.terminate()

    // 06 The calendar. The current month can be a day old, so the shot shows
    // the full month before it.
    app = launch(language, locale)
    awaitToday(app)
    Driver.openTab(app, calendarTab)
    require(app, "calendar-grid", "the calendar")
    let previous = element(app, "calendar-previous")
    XCTAssertTrue(previous.waitForExistence(timeout: 10), "previous month button")
    previous.tap()
    // The 15th is in the grid once the month before has loaded (an edition day is a button).
    let day = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'calendar-day-' AND identifier ENDSWITH '-15'")).firstMatch
    if !day.waitForExistence(timeout: 20) { failWithScreen(app, "calendar-\(language)", "the previous month has no days") }
    require(app, "calendar-highlights", "the selected day's highlight cards", timeout: 30)
    Thread.sleep(forTimeInterval: 3)
    // A grid past the page margins fails the run instead of shipping.
    assertMonthGridFits(app, shot: nil)
    attachShot(app, "\(language)-06-calendar")
  }

  // MARK: Helpers

  @MainActor
  private func launch(
    _ language: String, _ locale: String, prefs: String = "{}", settings: Bool = false, notifications: Bool = false
  ) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-AIDR_FIXTURE", "appstore",
      "-aidr.ui.prefs", prefs,
      "-aidr.ui.shareReset", "YES",
      "-aidr.read.reset", "YES",
      // The app opens on Feed; shot 01 and the stories start on Today.
      "-aidr.ui.tab", "today",
    ]
    if settings { app.launchArguments += ["-aidr.ui.settings", "YES"] }
    if notifications {
      app.launchArguments += [
        "-aidr.notify.enabled", "YES", "-aidr.ui.notifyAuth", "authorized", "-aidr.ui.settingsRow", "settings-notify-toggle",
      ]
    }
    app.launch()
    return app
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

  @MainActor
  private func require(_ app: XCUIApplication, _ id: String, _ what: String, timeout: TimeInterval = 20) {
    if !element(app, id).waitForExistence(timeout: timeout) { failWithScreen(app, id, "\(what) never appeared") }
  }

  /// A red underline under "benchmark" in the headline, then a white label
  /// low on the picture. Ends in Text mode, with the label selected.
  @MainActor
  private func annotateCard(_ app: XCUIApplication, language: String) {
    require(app, "share-mode-draw", "the Draw mode button")
    element(app, "share-mode-draw").tap()
    require(app, "share-ink-red", "the ink colors")
    element(app, "share-ink-red").tap()
    Thread.sleep(forTimeInterval: 1)
    // The Vietnamese line, "benchmark suy luận", is longer.
    let end: CGFloat = language == "vi" ? 0.63 : 0.40
    dragOnCard(app, from: CGVector(dx: 0.11, dy: 0.321), to: CGVector(dx: end, dy: 0.317))
    if !element(app, "share-draw-undo").isEnabled { failWithScreen(app, "share-draw-\(language)", "the underline did not land on the card") }

    element(app, "share-mode-text").tap()
    require(app, "share-text-add", "the Add text button")
    element(app, "share-text-add").tap()
    let alert = app.alerts.firstMatch
    if !alert.waitForExistence(timeout: 10) { failWithScreen(app, "share-text-\(language)", "the Add text alert never appeared") }
    let field = alert.textFields.firstMatch
    field.tap()
    let text = language == "vi" ? "Đáng đọc" : "Worth a read"
    field.typeText(text)
    if field.value as? String != text { failWithScreen(app, "share-text-\(language)", "the alert holds \(String(describing: field.value))") }
    alert.buttons[language == "vi" ? "Thêm" : "Add"].tap()
    if !Driver.poll(timeout: 10, { !alert.exists }) { failWithScreen(app, "share-text-\(language)", "the Add text alert stayed up") }
    require(app, "share-ink-white", "the ink colors")
    element(app, "share-ink-white").tap()
    Thread.sleep(forTimeInterval: 1)
    // New text sits at the card's center, over the picture's glyph: move it below.
    dragOnCard(app, from: CGVector(dx: 0.5, dy: 0.5), to: CGVector(dx: 0.5, dy: 0.595))
    // A drag that misses the text clears the selection, which disables Delete.
    if !element(app, "share-text-delete").isEnabled { failWithScreen(app, "share-move-\(language)", "the text was not moved") }
  }

  /// Drags between two card-relative points (0...1) of the 4:5 card, which is
  /// centered in the preview with 24 pt side and 16 pt top and bottom margins.
  @MainActor
  private func dragOnCard(_ app: XCUIApplication, from: CGVector, to: CGVector) {
    let preview = element(app, "share-preview")
    let frame = preview.frame
    // The element can report the card's own frame or the whole preview area.
    let isCard = abs(frame.width / frame.height - 0.8) < 0.01
    let width = isCard ? frame.width : min(frame.width - 48, (frame.height - 32) * 0.8)
    let height = width / 0.8
    let center = preview.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    func point(_ unit: CGVector) -> XCUICoordinate {
      center.withOffset(CGVector(dx: (unit.dx - 0.5) * width, dy: (unit.dy - 0.5) * height))
    }
    point(from).press(forDuration: 0.05, thenDragTo: point(to), withVelocity: .slow, thenHoldForDuration: 0.2)
    Thread.sleep(forTimeInterval: 0.5)
  }

  /// Room between the bottom of the bar and a section's first row: the
  /// section header sits there.
  private static let headerRoom: CGFloat = 56

  /// The bottom of the sheet's navigation bar. Read again after each drag: a
  /// large title collapses as the form scrolls.
  @MainActor
  private func barBottom(_ app: XCUIApplication) -> CGFloat {
    let bar = app.navigationBars.containing(.any, identifier: "settings-done").firstMatch
    if bar.exists { return bar.frame.maxY }
    return element(app, "settings-done").frame.maxY + 8
  }

  /// Brings `row` just under the bar, with its section header above it, by
  /// short drags. A swipe's fling carries the section past the top of the
  /// lazy form, and then the row is no longer in the tree: so drag up until
  /// it exists, drag back down while it is gone, then align it.
  @MainActor
  private func alignUnderBar(_ app: XCUIApplication, _ row: XCUIElement) {
    let window = app.windows.firstMatch
    let height = window.frame.height
    func drag(up: Bool, by step: CGFloat) {
      let from: CGFloat = up ? 0.7 : 0.35
      let to = up ? from - step : from + step
      window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: from))
        .press(
          forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: to)),
          withVelocity: .slow, thenHoldForDuration: 0.3)
      Thread.sleep(forTimeInterval: 0.6)
    }
    for _ in 0..<16 where !row.exists { drag(up: true, by: 0.25) }
    for _ in 0..<12 {
      guard row.exists else {
        drag(up: false, by: 0.15)
        continue
      }
      let shift = row.frame.minY - (barBottom(app) + Self.headerRoom)
      if abs(shift) < 12 { return }
      drag(up: shift > 0, by: min(max(abs(shift) / height, 0.03), 0.25))
    }
  }

  /// Fails unless `row` sits under the bar with room for its header, in the
  /// top half of the window, and the header, when it is in the tree, is not
  /// under the bar.
  @MainActor
  private func requireUnderBar(_ app: XCUIApplication, _ row: XCUIElement, header: XCUIElement, name: String) {
    let bar = barBottom(app)
    let height = app.windows.firstMatch.frame.height
    guard row.exists, row.isHittable else {
      failWithScreen(app, name, "the section's first row is not on screen")
      return
    }
    let top = row.frame.minY
    if top < bar + 20 || top > height / 2 {
      failWithScreen(app, name, "the section's first row starts at y \(top), want between \(bar + 20) and \(height / 2)")
    }
    if header.exists, header.frame.minY < bar - 1 {
      failWithScreen(app, name, "the section header starts at y \(header.frame.minY), under the bar ending at \(bar)")
    }
  }

  /// The digest is on screen and its pictures have had a moment to draw.
  @MainActor
  private func awaitToday(_ app: XCUIApplication) {
    if !Driver.waitForDigest(app, timeout: 30) { failWithScreen(app, "today", "the fixture digest never appeared") }
    Thread.sleep(forTimeInterval: 3)
  }

  /// Opens the story of digest row 1 and waits for its picture.
  @MainActor
  private func openFirstStory(_ app: XCUIApplication) {
    Driver.row(app, 1).tap()
    require(app, "story-headline", "the story headline")
    Thread.sleep(forTimeInterval: 4)
  }
}
