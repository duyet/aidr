import XCTest

/// Settings > Account while signed out, in both languages. CI never signs in:
/// the English test opens Clerk's AuthView and checks that its sign-in field
/// loads, which needs the production key and the aidr.today/__clerk proxy to
/// answer, then stops there.
final class AccountJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testSignedOutEnglishOpensSignIn() {
    let app = launch(language: "en", locale: "en_US")
    let signIn = revealSignIn(app)
    XCTAssertEqual(signIn.label, "Sign in")
    attachShot(app, "account-signed-out-en")

    signIn.tap()
    let identifier = app.descendants(matching: .any)["clerk.auth.start.identifier"]
    if !identifier.waitForExistence(timeout: 45) {
      failWithScreen(app, "account-auth", "Clerk's AuthView never showed its sign-in field")
    }
    Thread.sleep(forTimeInterval: 2)
    attachShot(app, "account-auth-en")
  }

  @MainActor
  func testSignedOutVietnamese() {
    let app = launch(language: "vi", locale: "vi_VN")
    let signIn = revealSignIn(app)
    XCTAssertEqual(signIn.label, "Đăng nhập")
    attachShot(app, "account-signed-out-vi")
  }

  // MARK: Helpers

  /// Settings opens at launch (`-aidr.ui.settings YES`). The tab argument
  /// keeps the screen behind it the same whichever tab the app starts on.
  @MainActor
  private func launch(language: String, locale: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-aidr.ui.prefs", "{}",
      "-aidr.ui.tab", "today",
      "-aidr.ui.settings", "YES",
    ]
    app.launch()
    if !app.descendants(matching: .any)["settings-done"].waitForExistence(timeout: 45) {
      failWithScreen(app, "account-settings", "the Settings sheet never appeared")
    }
    return app
  }

  /// Swipes the form until the Sign in button is on screen. The form builds
  /// rows lazily, so it may not exist before then.
  @MainActor
  private func revealSignIn(_ app: XCUIApplication) -> XCUIElement {
    let button = app.descendants(matching: .any)["settings-account-sign-in"]
    for _ in 0..<12 where !(button.exists && button.isHittable) {
      app.swipeUp()
    }
    if !(button.exists && button.isHittable) {
      failWithScreen(app, "account-sign-in", "the Account section has no Sign in button")
    }
    Thread.sleep(forTimeInterval: 1)
    return button
  }
}
