import XCTest

/// The week strip is aligned: the visible page holds seven days, the first
/// starts inside the page margin and the seventh ends inside the window
/// instead of past its edge.
final class CalendarLayoutTests: XCTestCase {
  @MainActor
  func testWeekStripFitsTheWindowOnFirstOpen() {
    continueAfterFailure = false
    let app = Driver.app(tab: "calendar")
    app.launch()
    let strip = Driver.element(app, "calendar-strip")
    if !strip.waitForExistence(timeout: 30) {
      failWithScreen(app, "calendar-strip", "the week strip never appeared")
      return
    }
    assertWeekStripFits(app, shot: "calendar-strip-first-open")
  }

  /// The App Store path (shot 06): open on Today, switch to Calendar and tap
  /// the previous month at once, while the strip may still be moving. The
  /// month before can end inside this week, so the strip then also steps a
  /// week back with its own arrow, and must still rest on the margins.
  @MainActor
  func testWeekStripFitsAfterATabSwitchAndAMonthBack() {
    continueAfterFailure = false
    let app = Driver.app(tab: "today")
    app.launch()
    Driver.openTab(app, "Calendar")
    let previous = Driver.element(app, "calendar-previous")
    let month = Driver.element(app, "calendar-month")
    if !previous.waitForExistence(timeout: 30) || !month.waitForExistence(timeout: 10) {
      failWithScreen(app, "calendar-previous", "the calendar never appeared")
      return
    }
    let shown = month.label
    previous.tap()
    if !Driver.poll(timeout: 10, { month.label != shown }) {
      failWithScreen(app, "calendar-month-back", "the month title still reads \(shown) after Previous month")
      return
    }
    let label = Driver.element(app, "calendar-strip-label")
    let week = label.label
    Driver.tap(app, app.buttons.matching(identifier: "calendar-strip-previous").firstMatch)
    if !Driver.poll(timeout: 8, { label.label != week }) {
      failWithScreen(app, "calendar-strip-back", "the strip label still reads \(week) after Previous week")
      return
    }
    assertWeekStripFits(app, shot: "calendar-strip-month-back")
  }
}

extension XCTestCase {
  /// Waits for the strip to show one week, then fails unless its seven days
  /// sit inside the window with the page margin on both sides. `shot` names
  /// the screenshot kept for the CI artifact; nil keeps none, so a store run
  /// gets no extra picture.
  @MainActor
  func assertWeekStripFits(_ app: XCUIApplication, shot: String?, timeout: TimeInterval = 20) {
    let window = app.windows.firstMatch.frame
    var days: [CGRect] = []
    let fits = Driver.poll(timeout: timeout) {
      days = visibleStripDays(app, window: window)
      guard days.count == 7, let first = days.first, let last = days.last else { return false }
      return first.minX >= window.minX + 12 && last.maxX <= window.maxX - 8
    }
    if let shot { attachShot(app, shot) }
    if fits { return }
    let range = days.first.map { "\($0.minX)" } ?? "-"
    let end = days.last.map { "\($0.maxX)" } ?? "-"
    failWithScreen(
      app, shot ?? "calendar-strip",
      "the week strip shows \(days.count) days from x \(range) to \(end) in a window \(window.width) wide; want 7 days from x >= 12 to <= \(window.maxX - 8)"
    )
  }

  /// The strip days whose center is in the window, left to right. During a
  /// week change the old week fades as the new one slides in, so there can be
  /// more than seven for a moment. One snapshot of the tree.
  @MainActor
  func visibleStripDays(_ app: XCUIApplication, window: CGRect) -> [CGRect] {
    guard let root = try? app.snapshot() else { return [] }
    var out: [CGRect] = []
    var pending: [any XCUIElementSnapshot] = [root]
    while let node = pending.popLast() {
      if node.identifier.hasPrefix("calendar-strip-day-"), node.frame.midX > window.minX, node.frame.midX < window.maxX {
        out.append(node.frame)
      }
      pending.append(contentsOf: node.children)
    }
    return out.sorted { $0.minX < $1.minX }
  }
}
