import XCTest

/// The App Store screenshots (apps/ios/AppStore/screenshots.md): eight shots per
/// language, read from the LIVE edition of today (`-AIDR_FIXTURE live`: the real
/// site, real story pictures). The workflow's scripts/check-live-feed.py has
/// already checked that the Today rows have pictures; here the story and brief
/// shots fail when their picture is a placeholder. Attachments are named `<lang>-<NN>-<slug>`. The ios-screenshots
/// workflow runs this class on a 6.3 inch and a 6.9 inch iPhone with the
/// status bar set to 9:41 and drops the alpha channel; the per-push UI run skips it.
final class AppStoreScreenshotTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testEnglish() { shoot(language: "en", locale: "en_US", archiveTab: "Archive") }

  @MainActor
  func testVietnamese() { shoot(language: "vi", locale: "vi_VN", archiveTab: "Lưu trữ") }

  private static let dark = #"{"appearance":"dark"}"#
  /// Cream paper, New York (the serif face) and the violet accent.
  private static let customized = #"{"appearance":"cream","bodyFont":"serif","headFont":"serif","accent":"violet"}"#

  @MainActor
  private func shoot(language: String, locale: String, archiveTab: String) {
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
    // The page's id says whether it has a picture: "plain" is a placeholder.
    require(app, "brief-story-1-image", "the first brief story with its real picture", timeout: 30)
    Thread.sleep(forTimeInterval: 3)
    attachShot(app, "\(language)-01-feed")
    app.terminate()

    // 03 The first story in dark mode. Its Read next rows load after the
    // story: wait for them, or the shot shows the header with nothing under it.
    app = launch(language, locale, prefs: Self.dark)
    awaitToday(app)
    openFirstStory(app)
    // A video's poster is whatever the publisher posted, often a meme that does
    // not belong in the store. Page on to the first story with no video.
    for _ in 0..<5 {
      _ = element(app, "story-hero").waitForExistence(timeout: 10)
      guard Driver.heroPlaysVideo(app) else { break }
      app.swipeLeft()
      Thread.sleep(forTimeInterval: 4)
    }
    XCTAssertFalse(Driver.heroPlaysVideo(app), "six video stories in a row: no real picture to show")
    // A hero with no video is hidden from accessibility while it shows a placeholder, so this
    // fails the run instead of shipping dummy art.
    require(app, "story-hero", "the story's real picture", timeout: 30)
    require(app, "read-next-1", "the first Read next row", timeout: 30)
    Thread.sleep(forTimeInterval: 1)
    attachShot(app, "\(language)-03-story")
    // After the shot: the row can be scrolled to and takes a tap.
    let readNext = element(app, "read-next-1")
    if !Driver.reveal(app, readNext) || !readNext.isHittable {
      failWithScreen(app, "read-next-\(language)", "the first Read next row does not reach the screen")
    }
    app.terminate()

    // 04 Share as image with a gradient background. The More menu sits in the
    // story's actions row under the tags; the composer opens ready to send, and Edit shows the controls.
    app = launch(language, locale)
    awaitToday(app)
    openFirstStory(app)
    require(app, "story-share-menu", "the More menu on the story's actions row")
    // An inline Menu can be a wrapper and a button with one id: tap the button.
    let more = app.buttons.matching(identifier: "story-share-menu").firstMatch
    if !Driver.reveal(app, more) {
      failWithScreen(app, "story-share-menu", "the More menu does not reach the screen")
    }
    more.tap()
    require(app, "story-share-image", "Share as image in the menu")
    element(app, "story-share-image").tap()
    require(app, "share-preview", "the share composer")
    require(app, "share-edit", "Edit on the ready composer")
    element(app, "share-edit").tap()
    let gradient = app.buttons["share-bg-gradient-2"]
    if gradient.waitForExistence(timeout: 5) { gradient.tap() }
    annotateCard(app, language: language)
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "\(language)-04-share")
    app.terminate()

    // 05 The weekly edition cards: the Archive tab, Weeks segment.
    app = launch(language, locale)
    awaitToday(app)
    Driver.openArchive(app, segment: "weeks", label: archiveTab)
    let weeks = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'weeks-row-'")).firstMatch
    // A tab tap can be dropped (run 47805668926 stayed on Today): tap once more.
    if !weeks.waitForExistence(timeout: 10) { Driver.openArchive(app, segment: "weeks", label: archiveTab) }
    // A dropped connection leaves "Couldn't load" with a Try again button.
    let retry = app.buttons.matching(identifier: "archive-unavailable").firstMatch
    if retry.exists { Driver.tap(app, retry) }
    if !weeks.waitForExistence(timeout: 30) { failWithScreen(app, "weeks-\(language)", "the weekly edition cards never appeared") }
    Thread.sleep(forTimeInterval: 3)
    attachShot(app, "\(language)-05-weeks")
    app.terminate()

    // 07 Display & text with the cream look, New York and violet.
    app = launch(language, locale, prefs: Self.customized, settings: true)
    require(app, "settings-done", "the Aa sheet")
    require(app, "settings-row-display", "the Display & text row")
    element(app, "settings-row-display").tap()
    require(app, "settings-appearance-cream", "the appearance swatches")
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "\(language)-07-customize")
    app.terminate()

    // 08 The Notifications page, every switch on. The permission is answered
    // by the launch hook: the system alert is not part of the shot.
    app = launch(language, locale, settings: true, notifications: true)
    require(app, "settings-done", "the Settings sheet", timeout: 45)
    require(app, "settings-row-notifications", "the Notifications row")
    element(app, "settings-row-notifications").tap()
    require(app, "settings-notify-weekly", "the notification switches")
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "\(language)-08-notifications")
    app.terminate()

    // 06 The calendar: the Archive tab, Calendar segment. The current month can
    // be a day old, so the shot shows the full month before it.
    app = openPreviousMonth(language, locale, archiveTab: archiveTab)
    Thread.sleep(forTimeInterval: 3)
    // A grid past the page margins fails the run instead of shipping.
    assertMonthGridFits(app, shot: nil)
    attachShot(app, "\(language)-06-calendar")
  }

  // MARK: Helpers

  /// The calendar on the month before this one, its days and highlight cards
  /// loaded. The month and the day come from the live site, and one dropped TLS
  /// connection leaves "Couldn't load" (run 48471716026), so a failed load
  /// relaunches the app, up to three times.
  @MainActor
  private func openPreviousMonth(_ language: String, _ locale: String, archiveTab: String) -> XCUIApplication {
    for attempt in 1...3 {
      let app = launch(language, locale)
      awaitToday(app)
      Driver.openArchive(app, segment: "calendar", label: archiveTab)
      require(app, "calendar-grid", "the calendar")
      let previous = element(app, "calendar-previous")
      XCTAssertTrue(previous.waitForExistence(timeout: 10), "previous month button")
      previous.tap()
      // The 15th is a button once the month before has loaded (an edition day is one).
      let day = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'calendar-day-' AND identifier ENDSWITH '-15'")).firstMatch
      let failed = app.buttons.matching(identifier: "archive-unavailable").firstMatch
      _ = Driver.poll(timeout: 75) { day.exists || failed.exists }
      if day.exists, element(app, "calendar-highlights").waitForExistence(timeout: 30) { return app }
      if attempt == 3 {
        failWithScreen(app, "calendar-\(language)", "the previous month or its highlights did not load")
      }
      app.terminate()
    }
    return XCUIApplication()
  }

  @MainActor
  private func launch(
    _ language: String, _ locale: String, prefs: String = "{}", settings: Bool = false, notifications: Bool = false
  ) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-AIDR_FIXTURE", "live",
      "-aidr.ui.prefs", prefs,
      "-aidr.ui.shareReset", "YES",
      "-aidr.read.reset", "YES",
      // The app opens on Feed; shot 01 and the stories start on Today.
      "-aidr.ui.tab", "today",
    ]
    if settings { app.launchArguments += ["-aidr.ui.settings", "YES"] }
    if notifications {
      app.launchArguments += [
        "-aidr.notify.enabled", "YES", "-aidr.ui.notifyAuth", "authorized",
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

  /// A red underline under the first words of the headline, then a white label
  /// low on the picture. Ends in Text mode, with the label selected.
  @MainActor
  private func annotateCard(_ app: XCUIApplication, language: String) {
    require(app, "share-mode-draw", "the Draw mode button")
    element(app, "share-mode-draw").tap()
    require(app, "share-ink-red", "the ink colors")
    element(app, "share-ink-red").tap()
    Thread.sleep(forTimeInterval: 1)
    // A live headline wraps at an unknown line count, but its first line always
    // sits right under the date line (about 19% down the card): underline the
    // first words of that line, EN and VI alike. The 3rd line (0.32) is a fixture guess.
    dragOnCard(app, from: CGVector(dx: 0.11, dy: 0.197), to: CGVector(dx: 0.50, dy: 0.195))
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
    // Vietnamese typing can settle late and compose differently: compare composed text.
    let typed = { (field.value as? String)?.precomposedStringWithCanonicalMapping }
    let want = text.precomposedStringWithCanonicalMapping
    if !Driver.poll(timeout: 8, { typed() == want }) { failWithScreen(app, "share-text-\(language)", "the alert holds \(String(describing: field.value))") }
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

  /// The digest is on screen and its pictures have had a moment to draw.
  @MainActor
  private func awaitToday(_ app: XCUIApplication) {
    if !Driver.waitForDigest(app, timeout: 30) { failWithScreen(app, "today", "the live digest never appeared") }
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
