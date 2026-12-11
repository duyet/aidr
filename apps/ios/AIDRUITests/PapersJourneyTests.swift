import XCTest

/// Paper of the day and model releases on the App Store fixture, so the
/// papers, the releases and their dates are the same on every run: the card
/// on Today opens the paper with its diagram and earlier picks, closing the
/// card keeps it closed, the topic sheet opens the releases and a release
/// opens its story, Settings > Interests opens a pick on Today, and a
/// Vietnamese reader never sees an English explainer.
final class PapersJourneyTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  /// `keepCard` leaves a closed card closed: without it the launch forgets the close.
  @MainActor
  private func launch(
    language: String = "en", keepCard: Bool = false, settings: Bool = false, tab: String = "today"
  ) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", language == "vi" ? "vi_VN" : "en_US",
      "-AIDR_FIXTURE", "appstore",
      "-aidr.ui.prefs", #"{"language":"\#(language)"}"#,
      "-aidr.ui.tab", tab,
      "-aidr.read.reset", "YES",
    ]
    if !keepCard { app.launchArguments += ["-aidr.ui.paperCardReset", "YES"] }
    if settings { app.launchArguments += ["-aidr.ui.settings", "YES"] }
    app.launch()
    return app
  }

  @MainActor
  private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    Driver.element(app, id).firstMatch
  }

  @MainActor
  private func waitFor(_ app: XCUIApplication, _ id: String, _ message: String, timeout: TimeInterval = 30) -> Bool {
    if element(app, id).waitForExistence(timeout: timeout) { return true }
    failWithScreen(app, id, message)
    return false
  }

  @MainActor
  func testTheCardOpensThePaperWithItsDiagramAndEarlierPicks() {
    let app = launch()
    guard waitFor(app, "paper-card", "Today shows no paper card on a day with a pick", timeout: 45) else { return }
    XCTAssertTrue(Driver.waitForDigest(app), "the brief still shows under the card")
    attachShot(app, "papers-today-card-en")

    element(app, "paper-card").tap()
    guard waitFor(app, "paper-title", "the card did not open the paper") else { return }
    let title = element(app, "paper-title").label
    XCTAssertTrue(title.hasPrefix("One Clip Is Enough"), "today's pick, got: \(title)")
    XCTAssertTrue(element(app, "paper-tldr").exists, "the one-line take")
    XCTAssertTrue(element(app, "paper-open").exists && element(app, "paper-story").exists, "links to the paper and the story")
    attachShot(app, "papers-paper-top-en")

    for node in ["paper-node-problem", "paper-node-idea", "paper-node-steps", "paper-node-result", "paper-node-limits"] {
      XCTAssertTrue(Driver.reveal(app, element(app, node)), "the diagram draws \(node)")
    }
    XCTAssertTrue(element(app, "paper-node-steps").label.contains("Step 3"), "the steps are numbered in order")
    attachShot(app, "papers-paper-diagram-en")
    XCTAssertTrue(Driver.reveal(app, element(app, "paper-credit")), "the preprint label and the authors' credit")

    // An earlier pick opens its own page; Back returns to today's.
    let earlier = element(app, "paper-archive-1")
    Driver.tap(app, earlier)
    XCTAssertTrue(
      Driver.poll(timeout: 10) { self.element(app, "paper-title").label.hasPrefix("Synthetic Practice Problems") },
      "the archive row opened the day before's paper")
    attachShot(app, "papers-paper-earlier-en")
    Driver.back(app)
    XCTAssertTrue(Driver.poll(timeout: 10) { self.element(app, "paper-title").label == title }, "Back returns to today's paper")

    // The story link pushes the story the paper came from.
    Driver.tap(app, element(app, "paper-story"))
    XCTAssertTrue(element(app, "story-headline").waitForExistence(timeout: 20), "the paper's story opened")
  }

  @MainActor
  func testClosingTheCardKeepsItClosed() {
    let app = launch()
    guard waitFor(app, "paper-card-close", "no close button on the paper card", timeout: 45) else { return }
    element(app, "paper-card-close").tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !self.element(app, "paper-card").exists }, "the card closed")
    app.terminate()

    let again = launch(keepCard: true)
    XCTAssertTrue(Driver.waitForDigest(again), "Today painted")
    Thread.sleep(forTimeInterval: 2)
    XCTAssertFalse(element(again, "paper-card").exists, "a closed card stays closed for that day's pick")
  }

  @MainActor
  func testTheTopicSheetOpensModelReleasesAndAReleaseOpensItsStory() {
    let app = launch()
    XCTAssertTrue(Driver.waitForDigest(app), "Today painted")
    Driver.openTopicSheet(app)
    let pick = element(app, "daily-pick-models")
    XCTAssertTrue(pick.waitForExistence(timeout: 5), "Daily picks in the topic sheet")
    attachShot(app, "papers-topic-sheet-en")
    pick.tap()
    guard waitFor(app, "models-header", "Model releases did not open") else { return }
    // A release head is one element: its label carries the family, the organization and the kind.
    func release(_ kind: String) -> XCUIElement {
      app.descendants(matching: .any).matching(NSPredicate(
        format: "identifier BEGINSWITH 'model-release-' AND NOT (identifier BEGINSWITH 'model-release-story-') AND label CONTAINS %@",
        kind)).firstMatch
    }
    XCTAssertTrue(release("Open weights").waitForExistence(timeout: 10), "an open-weight release")
    XCTAssertTrue(Driver.reveal(app, release("API")), "an API release")
    attachShot(app, "papers-models-en")

    let story = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'model-release-story-'")).firstMatch
    Driver.tap(app, story)
    XCTAssertTrue(element(app, "story-headline").waitForExistence(timeout: 20), "the release opened its story")
  }

  /// Settings opens over Feed here, so the page has to move the reader to Today.
  @MainActor
  func testSettingsInterestsOpensThePaperOnToday() {
    let app = launch(settings: true, tab: "feed")
    guard waitFor(app, "settings-done", "the Settings sheet never appeared", timeout: 45) else { return }
    Driver.tap(app, element(app, "settings-row-interests"))
    let row = element(app, "settings-daily-pick-paper")
    Driver.tap(app, row)
    guard waitFor(app, "paper-title", "Settings did not open the paper") else { return }
    XCTAssertFalse(element(app, "settings-done").exists, "Settings closed")
    XCTAssertTrue(app.tabBars.buttons["Today"].isSelected, "the paper opened on Today")
  }

  /// The day before's pick has no Vietnamese explainer yet: the screen says so
  /// and shows no English text in its place.
  @MainActor
  func testAVietnameseReaderSeesNotReadyNeverTheEnglishExplainer() {
    let app = launch(language: "vi")
    guard waitFor(app, "paper-card", "Today shows no paper card in Vietnamese", timeout: 45) else { return }
    element(app, "paper-card").tap()
    guard waitFor(app, "paper-tldr", "today's pick has a Vietnamese explainer") else { return }
    XCTAssertTrue(element(app, "paper-tldr").label.contains("cánh tay robot"), "the Vietnamese one-line take")
    attachShot(app, "papers-paper-top-vi")

    Driver.tap(app, element(app, "paper-archive-1"))
    guard waitFor(app, "paper-not-ready", "the not-ready note") else { return }
    XCTAssertFalse(element(app, "paper-tldr").exists, "no explainer in its place")
    XCTAssertFalse(element(app, "paper-diagram").exists, "no diagram in its place")
    let english = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'practice sets'")).firstMatch
    XCTAssertFalse(english.exists, "the English explainer never stands in")
    attachShot(app, "papers-paper-not-ready-vi")
  }
}
