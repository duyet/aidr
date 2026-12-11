import XCTest

/// Runs only under the AIDRRelease scheme (ios.yml, job release-smoke): the one
/// launch of the Release configuration. The launch hooks of the UI journeys
/// are compiled out of it, so the app must ignore them, and the Debug-only
/// "Send a test now" button must not be in Settings.
final class ReleaseSmokeTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  private func one(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    Driver.element(app, id).firstMatch
  }

  @MainActor
  func testReleaseIgnoresHooksAndHasNoTestButton() {
    #if DEBUG
    XCTFail("ReleaseSmokeTests runs only under the AIDRRelease scheme (Release configuration)")
    #else
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-aidr.ui.tab", "today", "-aidr.ui.settings", "YES", "-aidr.ui.notifyAuth", "authorized",
      // The saved state itself, not a hook: Release reads it, so the first-launch setup stays shut.
      "-aidr.onboarding", "finished",
    ]
    app.launch()

    let feedTab = app.tabBars.buttons["Feed"]
    guard feedTab.waitForExistence(timeout: 30) else {
      return failWithScreen(app, "release-tabs", "the tab bar never appeared")
    }
    // Release reads the live API, which a CI runner sometimes cannot reach: the Feed then shows
    // "Couldn't load" instead of the cover (run 48420785624). Retry a few times, then judge by
    // the selected tab, which is what a launch hook would have changed.
    let cover = one(app, "brief-cover")
    for _ in 0..<3 where !cover.waitForExistence(timeout: 20) {
      let retry = app.buttons["Try again"].firstMatch
      if retry.exists { retry.tap() }
    }
    XCTAssertTrue(feedTab.isSelected, "Release opens on the Feed tab, not the tab a launch hook asked for")
    XCTAssertFalse(
      one(app, "settings-done").waitForExistence(timeout: 5), "Release opened Settings from a launch hook")
    XCTAssertFalse(
      one(app, "settings-button").exists, "Release opened on Today from a launch hook; it opens on Feed")

    app.tabBars.buttons["Today"].tap()
    let aa = one(app, "settings-button")
    guard aa.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "release-today", "Today never showed its Settings button")
    }
    aa.tap()
    guard one(app, "settings-preset-ios").waitForExistence(timeout: 45) else {
      return failWithScreen(app, "release-settings", "the Settings sheet never opened")
    }

    let scroller = app.sheets.firstMatch.exists ? app.sheets.firstMatch : app
    let row = one(app, "settings-row-notifications")
    for _ in 0..<15 where !(row.exists && row.isHittable) { scroller.swipeUp() }
    guard row.exists else {
      return failWithScreen(app, "release-notify", "the Notifications row never scrolled into view")
    }
    row.tap()
    let toggle = one(app, "settings-notify-toggle")
    guard toggle.waitForExistence(timeout: 20) else {
      return failWithScreen(app, "release-notify", "the Notifications page never showed its switch")
    }
    XCTAssertFalse(
      one(app, "settings-notify-weekly").exists,
      "Release showed notification rows with the permission unanswered")
    let flip = app.switches["settings-notify-toggle"].exists ? app.switches["settings-notify-toggle"] : toggle
    flip.tap()
    let alert = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.firstMatch
    if !alert.waitForExistence(timeout: 8) {
      flip.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
    }
    guard alert.waitForExistence(timeout: 30) else {
      return failWithScreen(app, "release-permission", "the notification permission alert never appeared")
    }
    alert.buttons["Allow"].tap()
    // A slow runner can leave the alert up, or raise it again; the rows sit behind it.
    for _ in 0..<5 where alert.waitForExistence(timeout: 3) {
      if alert.buttons["Allow"].exists { alert.buttons["Allow"].tap() }
    }

    let weekly = one(app, "settings-notify-weekly")
    let testButton = one(app, "settings-test-button")
    let edition = one(app, "settings-edition-age")
    _ = weekly.waitForExistence(timeout: 20)
    var sawWeekly = false
    var sawTestButton = false
    for _ in 0..<15 {
      if weekly.exists { sawWeekly = true }
      if testButton.exists { sawTestButton = true }
      if sawWeekly && edition.exists && edition.isHittable { break }
      scroller.swipeUp()
    }
    if testButton.exists { sawTestButton = true }
    attachShot(app, "release-smoke-settings")
    XCTAssertTrue(sawWeekly, "the notification rows never rendered, so the test button check proves nothing")
    XCTAssertFalse(sawTestButton, "Release shows the Debug-only test notification button")
    #endif
  }
}
