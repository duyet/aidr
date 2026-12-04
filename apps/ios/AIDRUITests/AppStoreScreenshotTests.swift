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

    // 03 The first story in dark mode.
    app = launch(language, locale, prefs: Self.dark)
    awaitToday(app)
    openFirstStory(app)
    attachShot(app, "\(language)-03-story")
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
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "\(language)-04-share")
    app.terminate()

    // 05 The weekly edition cards.
    app = launch(language, locale)
    awaitToday(app)
    Driver.openTab(app, weeksTab)
    let weeks = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'weeks-row-'")).firstMatch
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
    for _ in 0..<12 where !(toggle.exists && toggle.isHittable) { app.swipeUp() }
    require(app, "settings-notify-weekly", "the notification switches")
    scrollUnderBar(app, header)
    Thread.sleep(forTimeInterval: 2)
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
    if notifications { app.launchArguments += ["-aidr.notify.enabled", "YES", "-aidr.ui.notifyAuth", "authorized"] }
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

  /// Drags the list until the section header sits just under the bar, the first
  /// thing a reader sees of it. Short drags: a long one flings past.
  @MainActor
  private func scrollUnderBar(_ app: XCUIApplication, _ header: XCUIElement) {
    let window = app.windows.firstMatch
    let height = window.frame.height
    let target = height * 0.17
    for _ in 0..<8 where header.exists {
      let shift = header.frame.minY - target
      if abs(shift) < height * 0.03 { break }
      let step = min(max(abs(shift) / height, 0.04), 0.3)
      let from = shift > 0 ? 0.65 : 0.4
      let to = shift > 0 ? from - step : from + step
      window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: from))
        .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: to)))
      Thread.sleep(forTimeInterval: 0.6)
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
