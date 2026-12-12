import XCTest

final class CalendarLayoutTests: XCTestCase {
  @MainActor
  func testMonthGridFitsTheWindowOnFirstOpen() {
    continueAfterFailure = false
    let app = Driver.app(tab: "calendar")
    app.launch()
    if !Driver.element(app, "calendar-grid").waitForExistence(timeout: 30) {
      failWithScreen(app, "calendar-grid", "the month grid never appeared")
      return
    }
    assertMonthGridFits(app, shot: "calendar-grid-first-open")
    let legend = Driver.element(app, "calendar-legend")
    XCTAssertTrue(legend.waitForExistence(timeout: 10), "the legend never appeared")
    XCTAssertLessThan(legend.frame.height, 28, "the legend wrapped past one line")
  }

  @MainActor
  func testMonthGridFitsAfterATabSwitchAndAMonthBack() {
    continueAfterFailure = false
    let app = Driver.app(tab: "today")
    app.launch()
    Driver.openArchive(app, segment: "calendar")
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
    assertMonthGridFits(app, shot: "calendar-grid-month-back")
  }
}

extension XCTestCase {
  @MainActor
  func assertMonthGridFits(_ app: XCUIApplication, shot: String?, timeout: TimeInterval = 30) {
    let window = app.windows.firstMatch.frame
    var grid = CGRect.zero
    var days: [(id: String, frame: CGRect)] = []
    let fits = Driver.poll(timeout: timeout) {
      (grid, days) = monthGrid(app)
      guard !days.isEmpty, grid.minX >= window.minX + 12, grid.maxX <= window.maxX - 8 else { return false }
      return Set(days.map { $0.id.prefix(20) }).count == 1
        && days.allSatisfy { $0.frame.minX >= grid.minX - 1 && $0.frame.maxX <= grid.maxX + 1 }
    }
    if let shot { attachShot(app, shot) }
    if fits { return }
    let ids = days.map { $0.id }
    failWithScreen(
      app, shot ?? "calendar-grid",
      "the month grid spans x \(grid.minX) to \(grid.maxX) with days \(ids) in a window \(window.width) wide"
    )
  }

  @MainActor
  private func monthGrid(_ app: XCUIApplication) -> (CGRect, [(id: String, frame: CGRect)]) {
    guard let root = try? app.snapshot() else { return (.zero, []) }
    var grid = CGRect.zero
    var days: [(id: String, frame: CGRect)] = []
    var pending: [any XCUIElementSnapshot] = [root]
    while let node = pending.popLast() {
      if node.identifier == "calendar-grid" { grid = node.frame }
      if node.identifier.hasPrefix("calendar-day-") { days.append((node.identifier, node.frame)) }
      pending.append(contentsOf: node.children)
    }
    return (grid, days)
  }
}
