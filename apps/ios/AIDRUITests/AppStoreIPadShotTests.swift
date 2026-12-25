import XCTest

/// One Today shot per language on the 13 inch iPad. App Review requires that
/// size once the app runs on iPad, and the iPhone listing shots are the wrong size.
final class AppStoreIPadShotTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testEnglish() { shoot(language: "en", locale: "en_US") }

  @MainActor
  func testVietnamese() { shoot(language: "vi", locale: "vi_VN") }

  @MainActor
  private func shoot(language: String, locale: String) {
    let app = XCUIApplication()
    app.launchArguments += [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-AIDR_FIXTURE", "live",
      "-aidr.ui.shareReset", "YES",
      "-aidr.read.reset", "YES",
      "-aidr.ui.tab", "today",
    ]
    app.launch()
    if !Driver.waitForDigest(app, timeout: 45) {
      failWithScreen(app, "ipad-\(language)", "the live digest never appeared")
    }
    Thread.sleep(forTimeInterval: 3)
    attachShot(app, "\(language)-01-today")
  }
}
