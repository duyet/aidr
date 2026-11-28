import XCTest

/// Performance numbers for the CI history (apps/ios/perf/README.md). They run
/// on a simulator in a Debug build, so read them as a trend across master
/// builds, never as device numbers. Each metric group is its own test: a
/// signpost metric the simulator cannot report fails only its own test, and
/// scripts/perf-metrics.py drops metrics with no measurements.
final class PerformanceTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  private func options(iterations: Int = 3, manual: Bool = false) -> XCTMeasureOptions {
    let options = XCTMeasureOptions()
    options.iterationCount = iterations
    if manual { options.invocationOptions = [.manuallyStart, .manuallyStop] }
    return options
  }

  /// A launched app with the digest on screen and the scroll view settled.
  @MainActor
  private func launchedToday() -> XCUIApplication {
    let app = Driver.app()
    app.launch()
    if !Driver.waitForDigest(app) { failWithScreen(app, "perf-today", "digest row 1 never appeared") }
    Thread.sleep(forTimeInterval: 3)
    return app
  }

  /// One online launch, so the snapshot is on disk for the warm tests.
  @MainActor
  private func primeSnapshot() {
    let app = Driver.app()
    app.launch()
    if !Driver.waitForDigest(app) { failWithScreen(app, "perf-prime", "digest row 1 never appeared") }
    Thread.sleep(forTimeInterval: 5)
    app.terminate()
  }

  // MARK: Launch

  /// Process launch until the app answers, the standard XCTest launch metric.
  @MainActor
  func testColdLaunch() {
    primeSnapshot()
    let app = Driver.app()
    measure(metrics: [XCTApplicationLaunchMetric(waitUntilResponsive: true)], options: options(iterations: 5)) {
      MainActor.assumeIsolated { app.launch() }
    }
  }

  /// Launch until digest row 1 exists, with the snapshot on disk and the API
  /// reachable. Row 1 is painted from the snapshot; the refresh runs behind it.
  @MainActor
  func testTimeToFirstContentWarm() {
    primeSnapshot()
    timeToFirstContent(Driver.app())
  }

  /// The same with the API unreachable: only the disk snapshot can paint.
  @MainActor
  func testTimeToFirstContentWarmOffline() {
    primeSnapshot()
    timeToFirstContent(Driver.app(offline: true))
  }

  @MainActor
  private func timeToFirstContent(_ app: XCUIApplication) {
    measure(metrics: [XCTClockMetric()], options: options(iterations: 5, manual: true)) {
      MainActor.assumeIsolated {
        startMeasuring()
        app.launch()
        let appeared = Driver.waitForDigest(app, timeout: 30)
        stopMeasuring()
        if !appeared { failWithScreen(app, "perf-first-content", "digest row 1 never appeared") }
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
  func testScrollDeceleration() {
    let app = launchedToday()
    measure(metrics: [XCTOSSignpostMetric.scrollDecelerationMetric], options: options(iterations: 5)) {
      MainActor.assumeIsolated { scrollToday(app) }
    }
  }

  @MainActor
  func testScrollDragging() {
    let app = launchedToday()
    measure(metrics: [XCTOSSignpostMetric.scrollDraggingMetric], options: options(iterations: 5)) {
      MainActor.assumeIsolated { scrollToday(app) }
    }
  }

  /// Frames that missed their deadline while the list scrolled.
  @MainActor
  func testScrollHitches() {
    let app = launchedToday()
    measure(metrics: [XCTHitchMetric(application: app)], options: options(iterations: 5)) {
      MainActor.assumeIsolated { scrollToday(app) }
    }
  }

  // MARK: Navigation

  @MainActor
  private func openStoryAndBack(_ app: XCUIApplication) {
    Driver.row(app, 1).tap()
    if !Driver.element(app, "story-screen").waitForExistence(timeout: 15) {
      failWithScreen(app, "perf-story", "the story never opened")
      return
    }
    Driver.back(app)
    _ = Driver.row(app, 1).waitForExistence(timeout: 10)
  }

  /// The push transition of a digest row into its story.
  @MainActor
  func testStoryOpenTransition() {
    let app = launchedToday()
    measure(metrics: [XCTOSSignpostMetric.navigationTransitionMetric], options: options(iterations: 5)) {
      MainActor.assumeIsolated { openStoryAndBack(app) }
    }
  }

  // MARK: Memory and CPU

  /// Today, a story, back, the AI;DR tab, and back to Today.
  @MainActor
  private func journey(_ app: XCUIApplication) {
    openStoryAndBack(app)
    Driver.openTab(app, "AI;DR")
    Thread.sleep(forTimeInterval: 3)
    Driver.openTab(app, "Today")
    _ = Driver.row(app, 1).waitForExistence(timeout: 10)
  }

  @MainActor
  func testJourneyMemory() {
    let app = launchedToday()
    measure(metrics: [XCTMemoryMetric(application: app)], options: options()) {
      MainActor.assumeIsolated { journey(app) }
    }
  }

  @MainActor
  func testJourneyCPU() {
    let app = launchedToday()
    measure(metrics: [XCTCPUMetric(application: app)], options: options()) {
      MainActor.assumeIsolated { journey(app) }
    }
  }

  @MainActor
  func testJourneyDuration() {
    let app = launchedToday()
    measure(metrics: [XCTClockMetric()], options: options()) {
      MainActor.assumeIsolated { journey(app) }
    }
  }
}
