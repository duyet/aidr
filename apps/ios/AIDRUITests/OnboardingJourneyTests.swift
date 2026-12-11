import XCTest

/// The first-launch setup on the App Store fixture: a reader picks a language,
/// their topics, a look and the daily brief, and Today shows their topics, also
/// after a relaunch. Topics picked on Today's sheet are the same ones Settings
/// shows. Skip leaves things as they were, and Settings runs it again.
/// `-aidr.ui.onboarding YES` shows it; every other launch hook keeps it shut.
final class OnboardingJourneyTests: XCTestCase {
  /// Every test here saves prefs (topics, a look) that later launches read.
  private var savedPrefs = false

  override func setUp() {
    continueAfterFailure = false
    savedPrefs = false
  }

  override func tearDown() async throws {
    if savedPrefs { await Driver.resetPrefs() }
  }

  @MainActor
  /// `prefs` nil keeps the prefs the last launch saved: a relaunch.
  private func launch(onboarding: Bool = true, prefs: String? = "{}", settings: Bool = false) -> XCUIApplication {
    savedPrefs = true
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-AIDR_FIXTURE", "appstore",
      "-aidr.ui.tab", "today",
      "-aidr.read.reset", "YES",
    ]
    if let prefs { app.launchArguments += ["-aidr.ui.prefs", prefs] }
    if onboarding { app.launchArguments += ["-aidr.ui.onboarding", "YES"] }
    if settings { app.launchArguments += ["-aidr.ui.settings", "YES"] }
    app.launch()
    return app
  }

  @MainActor
  private func step(_ app: XCUIApplication, _ id: String) {
    guard Driver.element(app, id).firstMatch.waitForExistence(timeout: 20) else {
      return failWithScreen(app, id, "the setup never showed \(id)")
    }
  }

  @MainActor
  private func tap(_ app: XCUIApplication, _ id: String) {
    let element = Driver.element(app, id).firstMatch
    // The setup's buttons sit in a bar under its page: tap them where they are.
    // A row the list has not drawn yet is scrolled to.
    if element.waitForExistence(timeout: 3), element.isHittable { return element.tap() }
    Driver.tap(app, element)
    if !element.exists { failWithScreen(app, id, "\(id) is missing") }
  }

  /// The label of Today's topic button, once it shows.
  @MainActor
  private func topicLabel(_ app: XCUIApplication) -> String {
    let button = app.buttons["topic-menu"].firstMatch
    guard button.waitForExistence(timeout: 45) else {
      failWithScreen(app, "topic-menu", "Today shows no topic button")
      return ""
    }
    return button.label
  }

  /// Clears the topics through Today's sheet, so they do not leak into the next test.
  @MainActor
  private func clearTopics(_ app: XCUIApplication) {
    Driver.openTopicSheet(app)
    tap(app, "chip-all")
    Driver.closeTopicSheet(app)
  }

  @MainActor
  func testANewReaderPicksTheirTopicsAndTodayShowsThemAfterARelaunch() {
    let app = launch()
    step(app, "onboarding-language")
    tap(app, "onboarding-language-en")
    tap(app, "onboarding-continue")

    step(app, "onboarding-interests")
    tap(app, "onboarding-interest-papers")
    XCTAssertTrue(Driver.element(app, "onboarding-interest-papers").firstMatch.isSelected, "the tile shows it is picked")
    tap(app, "onboarding-continue")

    step(app, "onboarding-look")
    tap(app, "onboarding-accent-blue")
    XCTAssertTrue(Driver.element(app, "onboarding-preview").firstMatch.exists, "the look has a live preview")
    attachShot(app, "onboarding-look")
    tap(app, "onboarding-continue")

    step(app, "onboarding-brief")
    XCTAssertTrue(Driver.element(app, "onboarding-remind").firstMatch.exists)
    tap(app, "onboarding-not-now")
    let alert = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.firstMatch
    XCTAssertFalse(alert.waitForExistence(timeout: 3), "Not now never raises the permission prompt")

    let skip = Driver.element(app, "onboarding-skip").firstMatch
    XCTAssertTrue(Driver.poll(timeout: 10) { !skip.exists }, "the setup closed")
    guard Driver.element(app, "day-header").firstMatch.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "onboarding-today", "Today never showed after the setup")
    }
    // Today shows the topic picked in the setup: the one store behind both.
    XCTAssertEqual(topicLabel(app), "Papers & research", "Today is narrowed to the setup's topic")
    let story = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier == 'digest-row-1' OR identifier == 'more-row-1'")).firstMatch
    XCTAssertTrue(Driver.reveal(app, story), "Today lists stories on the topic")
    attachShot(app, "onboarding-today-topics")
    app.terminate()

    // A relaunch keeps the topic.
    let again = launch(onboarding: false, prefs: nil)
    XCTAssertEqual(topicLabel(again), "Papers & research", "the topic survived a relaunch")
    clearTopics(again)
    XCTAssertEqual(topicLabel(again), "All topics")
  }

  /// Two topics picked on Today's sheet: the sheet stays open between them,
  /// the button counts them, a relaunch keeps them, and Settings > Interests
  /// shows the same two.
  @MainActor
  func testTwoTopicsFromTodaysSheetStayAfterARelaunchAndShowInSettings() {
    let app = launch(onboarding: false)
    XCTAssertEqual(topicLabel(app), "All topics")
    Driver.openTopicSheet(app)
    tap(app, "chip-models")
    tap(app, "chip-agents")
    XCTAssertTrue(Driver.element(app, "chip-models").firstMatch.isSelected, "the first topic stays picked")
    XCTAssertTrue(Driver.element(app, "chip-agents").firstMatch.isSelected, "the second topic is picked too")
    attachShot(app, "today-topic-sheet-two-topics")
    Driver.closeTopicSheet(app)
    XCTAssertEqual(topicLabel(app), "2 topics")
    app.terminate()

    let again = launch(onboarding: false, prefs: nil, settings: true)
    guard Driver.element(again, "settings-done").firstMatch.waitForExistence(timeout: 45) else {
      return failWithScreen(again, "topics-settings", "the Settings sheet never appeared")
    }
    tap(again, "settings-row-interests")
    XCTAssertTrue(Driver.element(again, "settings-interest-models").firstMatch.isSelected, "Settings shows the first topic")
    XCTAssertTrue(Driver.element(again, "settings-interest-agents").firstMatch.isSelected, "Settings shows the second topic")
    XCTAssertFalse(Driver.element(again, "settings-interest-papers").firstMatch.isSelected)
  }

  @MainActor
  func testSkipLeavesTheReadersChoicesAsTheyWere() {
    let app = launch(prefs: #"{"language":"en"}"#)
    step(app, "onboarding-language")
    tap(app, "onboarding-language-vi")
    // The setup switches language at once.
    let skip = Driver.element(app, "onboarding-skip").firstMatch
    XCTAssertTrue(Driver.poll(timeout: 5) { skip.label == "Bỏ qua" }, "the setup speaks Vietnamese at once")
    tap(app, "onboarding-skip")
    let tab = app.tabBars.buttons["Today"]
    XCTAssertTrue(tab.waitForExistence(timeout: 20), "Skip put English back and closed the setup")
    XCTAssertFalse(Driver.element(app, "onboarding-language").firstMatch.exists)
  }

  @MainActor
  func testSettingsRunsTheSetupAgainAndSkipKeepsTheirTopics() {
    let app = launch(onboarding: false, settings: true)
    guard Driver.element(app, "settings-done").firstMatch.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "onboarding-settings", "the Settings sheet never appeared")
    }
    XCTAssertFalse(Driver.element(app, "onboarding-skip").firstMatch.exists, "a launch hook keeps the setup shut")
    tap(app, "settings-row-interests")
    tap(app, "settings-interest-chips")
    XCTAssertTrue(Driver.element(app, "settings-interest-chips").firstMatch.isSelected)
    tap(app, "settings-rerun-setup")
    step(app, "onboarding-language")
    tap(app, "onboarding-skip")
    let chips = Driver.element(app, "settings-interest-chips").firstMatch
    XCTAssertTrue(chips.waitForExistence(timeout: 20), "Skip went back to Settings")
    XCTAssertTrue(chips.isSelected, "Skip kept the topics the reader had")
  }
}
