import XCTest

/// Drives the app, and Settings as a floor, while `scripts/profile-app.py` samples it from the Mac. Nothing is asserted about speed here.
/// The script makes the folder, so the tests skip everywhere else.
final class ProfileTests: XCTestCase {
  /// A simulator process sees the Mac's file system, so both sides can use one folder.
  private static let folder = URL(filePath: "/tmp/aidr-profile")
  private static let longest: TimeInterval = 240

  override func setUpWithError() throws {
    continueAfterFailure = false
    try XCTSkipUnless(
      FileManager.default.fileExists(atPath: Self.folder.path()), "scripts/profile-app.py is not running")
  }

  /// The same swipes as `PerformanceTests.testFeedPaging`.
  @MainActor
  func testFeedPaging() throws {
    let app = Driver.app(tab: nil)
    app.launch()
    guard Driver.element(app, "brief-cover").waitForExistence(timeout: 60) else {
      return failWithScreen(app, "profile-feed", "brief-cover never appeared")
    }
    Thread.sleep(forTimeInterval: 3)
    try sampled("feed") {
      for up in [true, true, true, false, false, false] {
        try step("feed") { if up { app.swipeUp() } else { app.swipeDown() } }
        Thread.sleep(forTimeInterval: 0.8)
      }
    }
  }

  /// The same swipes as `PerformanceTests.testStoryPagerSwipe`.
  @MainActor
  func testStoryPager() throws {
    let app = Driver.app()
    app.launch()
    if !Driver.waitForDigest(app) { return failWithScreen(app, "profile-today", "digest row 1 never appeared") }
    Thread.sleep(forTimeInterval: 3)
    Driver.row(app, 1).tap()
    guard Driver.element(app, "story-screen").waitForExistence(timeout: 30) else {
      return failWithScreen(app, "profile-story", "the story never opened")
    }
    Thread.sleep(forTimeInterval: 3)
    try sampled("story") {
      for left in [true, true, false, false] {
        try step("story") { if left { app.swipeLeft() } else { app.swipeRight() } }
        Thread.sleep(forTimeInterval: 0.6)
      }
    }
  }

  /// The Feed swipes on the Settings app's list: what a swipe costs an app that has nothing to do with this one,
  /// XCTest's reading of its screen included.
  @MainActor
  func testSettingsScroll() throws {
    let app = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
    app.launch()
    Thread.sleep(forTimeInterval: 3)
    try sampled("settings") {
      for up in [true, true, true, false, false, false] {
        try step("settings") { if up { app.swipeUp() } else { app.swipeDown() } }
        Thread.sleep(forTimeInterval: 0.8)
      }
    }
  }

  /// The same wall clock around `launch()` for this app and for Settings, which ships with the simulator.
  /// What Settings costs is the simulator and XCTest, not AI;DR.
  @MainActor
  func testLaunchFloor() throws {
    let apps = [("aidr", Driver.app(tab: nil)), ("settings", XCUIApplication(bundleIdentifier: "com.apple.Preferences"))]
    for _ in 0..<4 {
      for (name, app) in apps {
        app.terminate()
        Thread.sleep(forTimeInterval: 1)
        let began = Date()
        app.launch()
        try note("launch-floor", "\(name) \(Date().timeIntervalSince(began))")
      }
    }
  }

  /// Repeats `round` from the moment the script may sample until it says it is done.
  @MainActor
  private func sampled(_ name: String, _ round: @MainActor () throws -> Void) throws {
    try note("\(name).start", "ready")
    let stop = Self.folder.appending(path: "\(name).stop").path()
    let deadline = Date().addingTimeInterval(Self.longest)
    while !FileManager.default.fileExists(atPath: stop), Date() < deadline { try round() }
  }

  /// Writes when a swipe began and ended, so the script counts only the swipes inside its sample.
  @MainActor
  private func step(_ name: String, _ swipe: @MainActor () -> Void) throws {
    let began = Date().timeIntervalSince1970
    swipe()
    try note("\(name).swipes", "\(began) \(Date().timeIntervalSince1970)")
  }

  private func note(_ file: String, _ line: String) throws {
    let url = Self.folder.appending(path: file)
    let old = (try? Data(contentsOf: url)) ?? Data()
    try (old + Data("\(line)\n".utf8)).write(to: url)
  }
}
