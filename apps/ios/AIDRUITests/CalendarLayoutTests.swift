import XCTest

/// The week strip is aligned on first open: the visible page holds seven
/// days, and the seventh ends inside the window instead of past its edge.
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
    let window = app.windows.firstMatch.frame
    var days: [CGRect] = []
    let settled = Driver.poll(timeout: 20) {
      days = visibleStripDays(app, window: window)
      return days.count == 7
    }
    attachShot(app, "calendar-strip-first-open")
    XCTAssertTrue(settled, "the visible strip page holds \(days.count) days, not 7")
    guard let first = days.first, let last = days.last else { return }
    XCTAssertGreaterThanOrEqual(first.minX, window.minX, "the first strip day starts left of the window")
    XCTAssertLessThanOrEqual(last.maxX, window.maxX - 8, "the seventh strip day runs to the window edge (maxX \(last.maxX) of \(window.maxX))")
  }

  /// The strip holds every week's days, so only the days whose center is in
  /// the window count, left to right. One snapshot of the tree.
  @MainActor
  private func visibleStripDays(_ app: XCUIApplication, window: CGRect) -> [CGRect] {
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
