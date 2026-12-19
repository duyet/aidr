import XCTest

final class PerformanceTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  private func options(iterations: Int = 3, manual: Bool = false) -> XCTMeasureOptions {
    let options = XCTMeasureOptions()
    options.iterationCount = iterations
    if manual { options.invocationOptions = [.manuallyStart, .manuallyStop] }
    return options
  }

  @MainActor
  private func launchedToday() -> XCUIApplication {
    let app = Driver.app()
    app.launch()
    if !Driver.waitForDigest(app) { failWithScreen(app, "perf-today", "digest row 1 never appeared") }
    Thread.sleep(forTimeInterval: 3)
    return app
  }

  nonisolated(unsafe) private static var primed = false

  @MainActor
  private func primeSnapshot() {
    if Self.primed { return }
    let app = Driver.app()
    app.launch()
    if !Driver.waitForDigest(app) { failWithScreen(app, "perf-prime", "digest row 1 never appeared") }
    Thread.sleep(forTimeInterval: 5)
    app.terminate()
    Self.primed = true
  }

  // MARK: Launch

  @MainActor
  func testColdLaunch() {
    primeSnapshot()
    let app = Driver.app()
    measure(metrics: [XCTApplicationLaunchMetric(waitUntilResponsive: true)], options: options(iterations: 5)) {
      MainActor.assumeIsolated { app.launch() }
    }
  }

  @MainActor
  func testTimeToFirstContentWarm() {
    primeSnapshot()
    timeToFirstContent(Driver.app())
  }

  @MainActor
  func testTimeToFirstContentWarmOffline() {
    primeSnapshot()
    timeToFirstContent(Driver.app(offline: true))
  }

  @MainActor
  func testTimeToFirstContentFeed() {
    primeSnapshot()
    timeToFirstContent(Driver.app(tab: nil), until: "brief-cover")
  }

  @MainActor
  private func timeToFirstContent(_ app: XCUIApplication, until id: String = "digest-row-1") {
    measure(metrics: [XCTClockMetric()], options: options(iterations: 3, manual: true)) {
      MainActor.assumeIsolated {
        startMeasuring()
        app.launch()
        let appeared = Driver.element(app, id).waitForExistence(timeout: 30)
        stopMeasuring()
        if !appeared { failWithScreen(app, "perf-first-content", "\(id) never appeared") }
        app.terminate()
      }
    }
  }

  // MARK: Scroll

  @MainActor
  private func scrollToday(_ app: XCUIApplication) {
    app.swipeUp(velocity: .fast)
    app.swipeUp(velocity: .fast)
    app.swipeDown(velocity: .fast)
    app.swipeDown(velocity: .fast)
  }

  @MainActor
  func testScroll() {
    let app = launchedToday()
    measure(metrics: [XCTOSSignpostMetric.scrollDraggingMetric], options: options(iterations: 5)) {
      MainActor.assumeIsolated { scrollToday(app) }
    }
  }

  // MARK: Navigation

  @MainActor
  private func openStoryAndBack(_ app: XCUIApplication) {
    Driver.row(app, 1).tap()
    // 30 s, not 15: a shared runner opening the live story can be slow, and a
    // missed wait used to fail two perf tests with no measurements at all.
    if !Driver.element(app, "story-screen").waitForExistence(timeout: 30) {
      failWithScreen(app, "perf-story", "the story never opened")
      return
    }
    Driver.back(app)
    _ = Driver.row(app, 1).waitForExistence(timeout: 10)
  }

  @MainActor
  func testStoryOpenTransition() {
    let app = launchedToday()
    measure(metrics: [XCTOSSignpostMetric.navigationTransitionMetric], options: options(iterations: 5)) {
      MainActor.assumeIsolated { openStoryAndBack(app) }
    }
  }

  @MainActor
  func testStoryPagerSwipe() {
    let app = launchedToday()
    Driver.row(app, 1).tap()
    guard Driver.element(app, "story-screen").waitForExistence(timeout: 15) else {
      failWithScreen(app, "perf-story-pager", "the story never opened")
      return
    }
    measure(metrics: [XCTClockMetric(), XCTCPUMetric(application: app)], options: options(iterations: 5)) {
      MainActor.assumeIsolated {
        for left in [true, true, false, false] {
          if left { app.swipeLeft() } else { app.swipeRight() }
          Thread.sleep(forTimeInterval: 0.6)
        }
        if !Driver.element(app, "story-screen").exists { failWithScreen(app, "perf-story-pager", "left the story") }
      }
    }
  }

  @MainActor
  func testFeedPaging() {
    primeSnapshot()
    let app = Driver.app(tab: nil)
    app.launch()
    guard Driver.element(app, "brief-cover").waitForExistence(timeout: 30) else {
      failWithScreen(app, "perf-feed-paging", "brief-cover never appeared")
      return
    }
    Thread.sleep(forTimeInterval: 3)
    measure(metrics: [XCTClockMetric(), XCTCPUMetric(application: app)], options: options(iterations: 5)) {
      MainActor.assumeIsolated {
        for up in [true, true, true, false, false, false] {
          if up { app.swipeUp() } else { app.swipeDown() }
          Thread.sleep(forTimeInterval: 0.8)
        }
      }
    }
  }

  @MainActor
  func testFeedIdle() {
    primeSnapshot()
    let app = Driver.app(tab: nil)
    app.launch()
    guard Driver.element(app, "brief-cover").waitForExistence(timeout: 30) else {
      failWithScreen(app, "perf-feed-idle", "brief-cover never appeared")
      return
    }
    Thread.sleep(forTimeInterval: 3)
    measure(metrics: [XCTClockMetric(), XCTCPUMetric(application: app)], options: options(iterations: 3)) {
      Thread.sleep(forTimeInterval: 16)
    }
  }

  // MARK: Memory and CPU

  @MainActor
  private func journey(_ app: XCUIApplication) {
    openStoryAndBack(app)
    Driver.openTab(app, "Feed")
    Thread.sleep(forTimeInterval: 3)
    Driver.openTab(app, "Today")
    _ = Driver.row(app, 1).waitForExistence(timeout: 10)
  }

  @MainActor
  func testJourney() {
    let app = launchedToday()
    let metrics: [XCTMetric] = [XCTMemoryMetric(application: app), XCTCPUMetric(application: app), XCTClockMetric()]
    measure(metrics: metrics, options: options()) {
      MainActor.assumeIsolated { journey(app) }
    }
  }
}
