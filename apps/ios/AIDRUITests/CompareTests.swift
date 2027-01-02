import XCTest

/// One visit to Feed for `scripts/profile-app.py compare`, which installs an older or a newer build before each one.
/// Runs on the Release configuration, so it uses nothing a Debug launch hook sets.
final class CompareTests: XCTestCase {
  private static let folder = URL(filePath: "/tmp/aidr-compare")

  override func setUpWithError() throws {
    continueAfterFailure = false
    try XCTSkipUnless(
      FileManager.default.fileExists(atPath: Self.folder.path()), "scripts/profile-app.py compare is not running")
  }

  @MainActor
  func testFeedPaging() throws {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.prefs", Driver.defaultPrefs,
      "-aidr.onboarding", "finished",
    ]
    app.launch()
    let cover = Driver.element(app, "brief-cover").firstMatch
    guard cover.waitForExistence(timeout: 60) else {
      return failWithScreen(app, "compare-feed", "brief-cover never appeared")
    }
    Thread.sleep(forTimeInterval: 3)
    let top = cover.frame.minY

    // XCTest reads the whole screen of the app it swipes, in that app's process. Swiping on the Home Screen's
    // coordinates makes the Home Screen pay instead, and the events still go to the app in front.
    let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    func drag(_ up: Bool) {
      let low = home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
      let high = home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
      (up ? low : high).press(
        forDuration: 0.02, thenDragTo: up ? high : low, withVelocity: .fast, thenHoldForDuration: 0)
    }
    drag(true)
    Thread.sleep(forTimeInterval: 1.5)
    let quiet = !cover.exists || cover.frame.midY < 0
    try note("driver", quiet ? "home-screen" : "app")
    if quiet {
      drag(false)
      Thread.sleep(forTimeInterval: 1.5)
    }

    func round(_ shots: Bool = false) throws {
      for (index, up) in [true, true, true, false, false, false].enumerated() {
        let began = Date().timeIntervalSince1970
        if quiet { drag(up) } else if up { app.swipeUp() } else { app.swipeDown() }
        try note("swipes", "\(began) \(Date().timeIntervalSince1970)")
        Thread.sleep(forTimeInterval: 0.8)
        if shots, up { try shoot("page-\(index + 2)") }
      }
    }

    // The first round loads the pages and their pictures.
    let shots = FileManager.default.fileExists(atPath: Self.folder.appending(path: "shots").path())
    if shots { try shoot("page-1") }
    try round(shots)
    Thread.sleep(forTimeInterval: 2)
    // The script reads the CPU time in the quiet second after each of these.
    try note("begin", "ready")
    Thread.sleep(forTimeInterval: 1)
    for _ in 0..<3 { try round() }
    try note("end", "done")
    Thread.sleep(forTimeInterval: 1)
    XCTAssertTrue(cover.exists && abs(cover.frame.minY - top) < 2, "the swipes did not come back to the cover")
  }

  @MainActor
  private func shoot(_ name: String) throws {
    Thread.sleep(forTimeInterval: 1)
    try XCUIScreen.main.screenshot().pngRepresentation.write(to: Self.folder.appending(path: "\(name).png"))
  }

  private func note(_ file: String, _ line: String) throws {
    let url = Self.folder.appending(path: file)
    let old = (try? Data(contentsOf: url)) ?? Data()
    try (old + Data("\(line)\n".utf8)).write(to: url)
  }
}
