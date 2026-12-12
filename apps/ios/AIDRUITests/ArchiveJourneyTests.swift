import XCTest

final class ArchiveJourneyTests: XCTestCase {
  @MainActor
  func testArchiveVietnamese() {
    runJourney(language: "vi", locale: "vi_VN", suffix: "vi", archiveLabel: "Lưu trữ")
  }

  @MainActor
  func testArchiveEnglish() {
    runJourney(language: "en", locale: "en_US", suffix: "en", archiveLabel: "Archive")
  }

  @MainActor
  func testCalendarDark() {
    continueAfterFailure = false
    let app = launch(language: "vi", locale: "vi_VN", dark: true)
    Driver.openArchive(app, segment: "calendar", label: "Lưu trữ")
    waitForCalendar(app)
    capture(app, "archive-calendar-dark")
    if waitFor(app, "calendar-highlight-", timeout: 45) {
      app.swipeUp()
      Thread.sleep(forTimeInterval: 2)
      capture(app, "archive-calendar-highlights-dark")
      for _ in 0..<4 { app.swipeDown() }
    }

    let openEdition = Driver.element(app, "calendar-open-edition")
    if openEdition.waitForExistence(timeout: 45) {
      Driver.tap(app, openEdition)
      if !waitFor(app, "week-story-", timeout: 45) { failWithTree(app, "week-dark") }
      Thread.sleep(forTimeInterval: 3)
      capture(app, "archive-week-dark")
      app.navigationBars.buttons.firstMatch.tap()
    }

    Driver.openArchive(app, segment: "weeks", label: "Lưu trữ")
    if !waitFor(app, "weeks-row-", timeout: 20) { failWithTree(app, "weeks-dark") }
    Thread.sleep(forTimeInterval: 4)
    capture(app, "archive-weeks-dark")
  }

  @MainActor
  func testCalendarSelectDay() {
    continueAfterFailure = false
    let app = launch(language: "en", locale: "en_US")
    Driver.openArchive(app, segment: "calendar", label: "Archive")
    waitForCalendar(app)

    let currentDay = selectedDay(app)
    app.buttons["calendar-previous"].tap()
    let moved = Driver.poll(timeout: 90) {
      let day = selectedDay(app)
      return !day.isEmpty && day.prefix(20) != currentDay.prefix(20)
    }
    if !moved { failWithTree(app, "month-selection") }

    let days = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'calendar-day-'"))
    for suffix in ["-15", "-10"] {
      let day = days.matching(NSPredicate(format: "identifier ENDSWITH %@", suffix)).firstMatch
      if !day.waitForExistence(timeout: 20) { failWithTree(app, "month-day") }
      let id = day.identifier
      Driver.tap(app, day)
      XCTAssertTrue(Driver.poll(timeout: 8, { selectedDay(app) == id }), "\(id) was not selected")
    }
    capture(app, "archive-calendar-selected-en")
  }

  @MainActor
  private func runJourney(language: String, locale: String, suffix: String, archiveLabel: String) {
    continueAfterFailure = false
    let app = launch(language: language, locale: locale)

    Driver.openArchive(app, segment: "calendar", label: archiveLabel)
    waitForCalendar(app)
    capture(app, "archive-calendar-\(suffix)")

    if elements(app, prefix: "calendar-day-").count < 7 {
      app.buttons["calendar-previous"].tap()
      waitForCalendar(app)
    }
    let days = elements(app, prefix: "calendar-day-")
    let dayCount = days.count
    XCTAssertGreaterThan(dayCount, 0, "no edition days in the month grid")
    days.element(boundBy: dayCount / 2).tap()
    if !waitFor(app, "calendar-open-day", timeout: 10) { failWithTree(app, "calendar-open-day") }

    if !waitFor(app, "calendar-highlight-", timeout: 45) { failWithTree(app, "calendar-highlights") }
    Driver.reveal(app, elements(app, prefix: "calendar-highlight-").firstMatch)
    Thread.sleep(forTimeInterval: 2)
    capture(app, "archive-calendar-highlights-\(suffix)")
    if !waitFor(app, "calendar-edition-story-", timeout: 45) { failWithTree(app, "calendar-edition") }
    Driver.reveal(app, elements(app, prefix: "calendar-edition-story-").firstMatch)
    Thread.sleep(forTimeInterval: 2)
    capture(app, "archive-calendar-edition-\(suffix)")

    Driver.tap(app, elements(app, prefix: "calendar-open-day").firstMatch)
    if !waitFor(app, "day-screen", timeout: 20) { failWithTree(app, "day-screen") }
    if !waitFor(app, "day-digest-", timeout: 45, or: "day-story-") { failWithTree(app, "day") }
    Thread.sleep(forTimeInterval: 5)
    capture(app, "archive-day-\(suffix)")
    for _ in 0..<12 where elements(app, prefix: "day-story-").count == 0 { app.swipeUp() }
    if elements(app, prefix: "day-story-").count == 0 { failWithTree(app, "day-ranked") }
    capture(app, "archive-day-ranked-\(suffix)")
    app.navigationBars.buttons.firstMatch.tap()

    waitForCalendar(app)
    if !waitFor(app, "calendar-edition", timeout: 45) { failWithTree(app, "calendar-edition-section") }
    let openEdition = Driver.element(app, "calendar-open-edition")
    XCTAssertTrue(openEdition.waitForExistence(timeout: 10), "no calendar-open-edition under the agenda")
    Driver.tap(app, openEdition)
    if !waitFor(app, "week-screen", timeout: 20) { failWithTree(app, "week-screen") }
    if !waitFor(app, "week-story-", timeout: 45) { failWithTree(app, "week") }
    Thread.sleep(forTimeInterval: 5)
    capture(app, "archive-week-\(suffix)")
    app.swipeUp()
    app.swipeUp()
    Thread.sleep(forTimeInterval: 2)
    capture(app, "archive-week-cards-\(suffix)")
    app.navigationBars.buttons.firstMatch.tap()

    Driver.openArchive(app, segment: "weeks", label: archiveLabel)
    if !waitFor(app, "weeks-row-", timeout: 20) { failWithTree(app, "weeks") }
    Thread.sleep(forTimeInterval: 8)
    capture(app, "archive-weeks-\(suffix)")
    app.swipeUp()
    Thread.sleep(forTimeInterval: 2)
    capture(app, "archive-weeks-more-\(suffix)")
  }

  @MainActor
  private func launch(language: String, locale: String, dark: Bool = false) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale]
    app.launchArguments += ["-aidr.ui.tab", "calendar"]
    if dark { app.launchArguments += ["-aidr.prefs", "<7b22617070656172616e6365223a226461726b227d>"] }
    app.launch()
    return app
  }

  @MainActor
  private func selectedDay(_ app: XCUIApplication) -> String {
    guard let root = try? app.snapshot() else { return "" }
    var out: [String] = []
    var pending: [any XCUIElementSnapshot] = [root]
    while let node = pending.popLast() {
      if node.identifier.hasPrefix("calendar-day-"), node.isSelected { out.append(node.identifier) }
      pending.append(contentsOf: node.children)
    }
    return out.sorted().joined(separator: ",")
  }

  @MainActor
  private func elements(_ app: XCUIApplication, prefix: String) -> XCUIElementQuery {
    app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", prefix))
  }

  @MainActor
  private func waitForCalendar(_ app: XCUIApplication) {
    if !waitFor(app, "calendar-grid", timeout: 30) { failWithTree(app, "calendar-grid") }
    let deadline = Date().addingTimeInterval(60)
    while Date() < deadline && elements(app, prefix: "calendar-day-").count < 1 {
      Thread.sleep(forTimeInterval: 1)
    }
    if elements(app, prefix: "calendar-day-").count < 1 { failWithTree(app, "calendar") }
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
