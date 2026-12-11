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
    assertSyncNote(app, contains: "Your settings stay on this iPhone")
    attachShot(app, "account-signed-out-en")

    signIn.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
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
    assertSyncNote(app, contains: "chỉ nằm trên iPhone này")
    attachShot(app, "account-signed-out-vi")
  }

  // MARK: Helpers

  /// Signed out, the footer says settings stay on this iPhone until sign-in
  /// (PrefsSync sends nothing then). The signed-in sync rows need a Clerk test
  /// account, which CI does not have.
  @MainActor
  private func assertSyncNote(_ app: XCUIApplication, contains text: String) {
    let note = app.descendants(matching: .any)["settings-account-sync-note"]
    if !note.waitForExistence(timeout: 10) {
      failWithScreen(app, "account-sync-note", "the Account footer has no sync note")
    }
    XCTAssertTrue(note.label.contains(text), "sync note reads: \(note.label)")
  }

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
    let row = app.descendants(matching: .any)["settings-row-account"]
    // Account sits low on the root; a swipe up cannot pull the sheet closed.
    for _ in 0..<6 where !(row.exists && row.isHittable) { app.swipeUp() }
    row.tap()
    return app
  }

  /// Waits for the Sign in button, the first row of the Account page.
  @MainActor
  private func revealSignIn(_ app: XCUIApplication) -> XCUIElement {
    let button = app.descendants(matching: .any)["settings-account-sign-in"]
    _ = button.waitForExistence(timeout: 10)
    // A row's frame, not isHittable: the form's cell can answer the hit test for its button.
    let window = app.windows.firstMatch.frame
    if !(button.exists && button.frame.midY > window.minY + 120 && button.frame.midY < window.maxY - 80) {
      failWithScreen(app, "account-sign-in", "the Account section has no Sign in button")
    }
    Thread.sleep(forTimeInterval: 1)
    return button
  }
}
