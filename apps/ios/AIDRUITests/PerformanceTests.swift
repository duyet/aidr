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

  /// Set once the snapshot is known to be on disk; the app's container
  /// outlives each launch, so one online launch serves every warm test.
  nonisolated(unsafe) private static var primed = false

  /// One online launch, so the snapshot is on disk for the warm tests.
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

  /// Launch on the Feed tab, where a reader starts, until the brief's cover
  /// exists. The cover paints from the snapshot, like Today's row 1.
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

  /// Dragging of the Today list. Deceleration is not measured: a fling's
  /// length is set by the swipe, so it read the same 2.43 s on every build.
  /// XCTHitchMetric reports nothing on the simulator.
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

  /// Sideways swipes along the list that opened a story, the pager a reader
  /// uses to go from one story to the next. XCTHitchMetric reports nothing on
  /// the simulator, so this reads as clock time and CPU across master builds.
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

  /// Page by page through the Feed brief, where a reader starts, and back to the cover.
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

  /// The same Feed brief, same 16 s window as `testFeedPaging`, with nobody touching
  /// it. What it reads is the app's own work (refreshes, older days, pictures,
  /// ambient tints); the paging number minus this one is what the swipes cost.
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

  /// Today, a story, back, the Feed tab, and back to Today.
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
