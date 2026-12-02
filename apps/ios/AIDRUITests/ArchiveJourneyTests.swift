import XCTest

/// The Archive journey: the calendar, a day, a week and the weeks list, in
/// both languages, plus the calendar in dark mode. Screenshots are kept for the
/// CI artifact. Assertions are about structure, since the content is live.
final class ArchiveJourneyTests: XCTestCase {
  @MainActor
  func testArchiveVietnamese() {
    runJourney(language: "vi", locale: "vi_VN", suffix: "vi", calendarTab: "Lịch", weeksTab: "Tuần")
  }

  @MainActor
  func testArchiveEnglish() {
    runJourney(language: "en", locale: "en_US", suffix: "en", calendarTab: "Calendar", weeksTab: "Weeks")
  }

  @MainActor
  func testCalendarDark() {
    let app = launch(language: "vi", locale: "vi_VN", dark: true)
    openTab(app, "Lịch")
    waitForCalendar(app)
    capture(app, "archive-calendar-dark")
  }

  // MARK: Journey

  @MainActor
  private func runJourney(language: String, locale: String, suffix: String, calendarTab: String, weeksTab: String) {
    continueAfterFailure = false
    let app = launch(language: language, locale: locale)

    // Calendar
    openTab(app, calendarTab)
    waitForCalendar(app)
    capture(app, "archive-calendar-\(suffix)")

    // A day from the middle of the grid.
    let days = elements(app, prefix: "calendar-day-")
    let dayCount = days.count
    XCTAssertGreaterThan(dayCount, 0, "no edition days in the month grid")
    days.element(boundBy: dayCount / 2).tap()
    if !waitFor(app, "calendar-open-day", timeout: 10) { failWithTree(app, "calendar-open-day") }
    elements(app, prefix: "calendar-open-day").firstMatch.tap()
    if !waitFor(app, "day-screen", timeout: 20) { failWithTree(app, "day-screen") }
    // The digest renders at once; the ranked list is lazy and only builds
    // its rows when they scroll into view. A day just past midnight has
    // ranked stories before its first AI;DR, so either one fills the page.
    if !waitFor(app, "day-digest-", timeout: 45, or: "day-story-") { failWithTree(app, "day") }
    Thread.sleep(forTimeInterval: 5)
    capture(app, "archive-day-\(suffix)")
    for _ in 0..<12 where elements(app, prefix: "day-story-").count == 0 { app.swipeUp() }
    if elements(app, prefix: "day-story-").count == 0 { failWithTree(app, "day-ranked") }
    capture(app, "archive-day-ranked-\(suffix)")
    app.navigationBars.buttons.firstMatch.tap()

    // A week
    waitForCalendar(app)
    let weekCells = elements(app, prefix: "calendar-week-")
    XCTAssertGreaterThan(weekCells.count, 0, "no linked weeks in the month grid")
    weekCells.element(boundBy: 0).tap()
    if !waitFor(app, "week-screen", timeout: 20) { failWithTree(app, "week-screen") }
    if !waitFor(app, "week-story-", timeout: 45) { failWithTree(app, "week") }
    Thread.sleep(forTimeInterval: 5)
    capture(app, "archive-week-\(suffix)")
    app.navigationBars.buttons.firstMatch.tap()

    // Weeks list
    openTab(app, weeksTab)
    if !waitFor(app, "weeks-row-", timeout: 20) { failWithTree(app, "weeks") }
    // Let the rows fetch their editions and thumbnails.
    Thread.sleep(forTimeInterval: 8)
    capture(app, "archive-weeks-\(suffix)")
  }

  // MARK: Helpers

  @MainActor
  private func launch(language: String, locale: String, dark: Bool = false) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale]
    // Dark through the reader prefs (JSON data in UserDefaults "aidr.prefs", as the
    // Brief journey does): the system style launch argument does not reach the app.
    // Launch-scoped, so no other test inherits dark mode.
    if dark { app.launchArguments += ["-aidr.prefs", "<7b22617070656172616e6365223a226461726b227d>"] }
    app.launch()
    return app
  }

  @MainActor
  private func openTab(_ app: XCUIApplication, _ label: String) {
    // Tab buttons carry the SF Symbol name as identifier; match the visible label.
    let tab = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    // After scrolling down, iOS 26 shrinks the tab bar to one pill holding
    // only the selected tab. A screen already at its top cannot scroll up to
    // bring it back, so tap the pill, which expands the bar as it does for a
    // reader, and fall back to scrolling up.
    for attempt in 0..<4 where !tab.waitForExistence(timeout: 2) {
      let pill = app.tabBars.buttons.firstMatch
      if attempt.isMultiple(of: 2), pill.exists { pill.tap() } else { app.swipeDown() }
    }
    if tab.waitForExistence(timeout: 20) {
      tab.tap()
    } else {
      app.buttons[label].firstMatch.tap()
    }
  }

  @MainActor
  private func elements(_ app: XCUIApplication, prefix: String) -> XCUIElementQuery {
    app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", prefix))
  }

  /// The grid is up and at least one edition day has loaded. A month's first
  /// days have only one or two editions, so more would never come.
  @MainActor
  private func waitForCalendar(_ app: XCUIApplication) {
    if !waitFor(app, "calendar-grid", timeout: 30) { failWithTree(app, "calendar-grid") }
    let deadline = Date().addingTimeInterval(60)
    while Date() < deadline && elements(app, prefix: "calendar-day-").count < 1 {
      Thread.sleep(forTimeInterval: 1)
    }
    if elements(app, prefix: "calendar-day-").count < 1 { failWithTree(app, "calendar") }
    // Thumbnails of the agenda rows.
    Thread.sleep(forTimeInterval: 5)
  }

  /// Polls for an element whose identifier starts with `prefix`. A plain poll, so a
  /// miss leaves no per-poll debug attachments (their names break the CI upload).
  @MainActor
  private func waitFor(_ app: XCUIApplication, _ prefix: String, timeout: TimeInterval, or other: String? = nil) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      if elements(app, prefix: prefix).count > 0 { return true }
      if let other, elements(app, prefix: other).count > 0 { return true }
      Thread.sleep(forTimeInterval: 1)
    }
    return false
  }

  @MainActor
  private func failWithTree(_ app: XCUIApplication, _ name: String) {
    capture(app, "failure-archive-\(name)")
    let tree = XCTAttachment(string: app.debugDescription)
    tree.name = "failure-tree-archive-\(name)"
    tree.lifetime = .keepAlways
    add(tree)
    XCTFail("\(name) screen never filled")
  }

  @MainActor
  private func capture(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
