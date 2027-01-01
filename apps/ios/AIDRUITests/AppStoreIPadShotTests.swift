import XCTest

/// Today on the 13 inch iPad, portrait then landscape, one pair per language.
/// App Review requires that size once the app runs on iPad. The iPhone shots are the wrong size.
final class AppStoreIPadShotTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testEnglish() { shoot(language: "en", locale: "en_US") }

  @MainActor
  func testVietnamese() { shoot(language: "vi", locale: "vi_VN") }

  /// Not for the store: the grid further down, and Today in Split View panes.
  @MainActor
  func testReviewLayouts() {
    let app = open(language: "en", locale: "en_US")
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 1)
    app.swipeUp()
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "review-landscape-scrolled")
    XCUIDevice.shared.orientation = .portrait
    Thread.sleep(forTimeInterval: 1)
    attachShot(app, "review-portrait-scrolled")
    app.terminate()
    XCUIDevice.shared.orientation = .landscapeLeft
    for pane in ["375", "678", "981"] {
      let split = open(language: "en", locale: "en_US", extra: ["-aidr.ui.pane", pane])
      attachShot(split, "review-split-\(pane)")
      split.terminate()
    }
    XCUIDevice.shared.orientation = .portrait
  }

  @MainActor
  private func shoot(language: String, locale: String) {
    let app = open(language: language, locale: locale)
    XCUIDevice.shared.orientation = .portrait
    attachShot(app, "\(language)-01-today")
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 1)
    attachShot(app, "\(language)-02-today-landscape")
    XCUIDevice.shared.orientation = .portrait
  }

  @MainActor
  private func open(language: String, locale: String, extra: [String] = []) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments += [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-AIDR_FIXTURE", "live",
      "-aidr.ui.shareReset", "YES",
      "-aidr.read.reset", "YES",
      "-aidr.ui.tab", "today",
    ] + extra
    app.launch()
    if !Driver.waitForDigest(app, timeout: 45) {
      failWithScreen(app, "ipad-\(language)", "the live digest never appeared")
    }
    Thread.sleep(forTimeInterval: 3)
    return app
  }
}
