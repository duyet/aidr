import XCTest

/// The first-launch setup on the App Store fixture: a reader picks a language,
/// their topics, a look and the daily brief, and Today lists their topics under
/// the brief (For you), also after a relaunch; "Only my topics" narrows the
/// lists, never the brief. Topics picked on Today's sheet are the same ones
/// Settings shows. Skip leaves things as they were, and Settings runs it again.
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

  @MainActor
  func testANewReaderPicksTheirTopicsAndTodayListsThemUnderTheBrief() {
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
    // Topics move up; nothing is hidden by default (#1325).
    XCTAssertEqual(topicLabel(app), "All topics", "a topic alone narrows nothing")
    let forYou = Driver.element(app, "for-you-header").firstMatch
    Driver.reveal(app, forYou)
    XCTAssertTrue(forYou.exists, "Today lists the reader's topics under the brief")
    XCTAssertTrue(Driver.element(app, "for-you-row-1").firstMatch.exists)
    attachShot(app, "onboarding-today-for-you")
    app.terminate()

    // A relaunch keeps the topic: For you is still there.
    let again = launch(onboarding: false, prefs: nil)
    XCTAssertEqual(topicLabel(again), "All topics")
    let forYouAgain = Driver.element(again, "for-you-header").firstMatch
    Driver.reveal(again, forYouAgain)
    XCTAssertTrue(forYouAgain.exists, "the topic survived a relaunch")

    // Only my topics: the list under the brief keeps the topic, the brief stays.
    Driver.openTopicSheet(again)
    Driver.flip(again, "topic-sheet-only-mine")
    Driver.closeTopicSheet(again)
    XCTAssertEqual(topicLabel(again), "Papers & research", "the button names the topic the lists keep")
    let more = Driver.element(again, "more-row-1").firstMatch
    XCTAssertTrue(Driver.reveal(again, more), "the topic's stories are listed under the brief")
    XCTAssertFalse(Driver.element(again, "for-you-header").firstMatch.exists, "every row is theirs: no For you")
    XCTAssertTrue(Driver.row(again, 1).exists, "the brief is still there")
    attachShot(again, "onboarding-today-only-my-topics")
  }

  /// Two topics picked on Today's sheet with "Only my topics": the sheet stays
  /// open between them, the button counts them, a relaunch keeps them, and
  /// Settings > Interests shows the same two and the switch on.
  @MainActor
  func testTwoTopicsFromTodaysSheetStayAfterARelaunchAndShowInSettings() {
    let app = launch(onboarding: false)
    XCTAssertEqual(topicLabel(app), "All topics")
    Driver.openTopicSheet(app)
    tap(app, "chip-models")
    tap(app, "chip-agents")
    XCTAssertTrue(Driver.element(app, "chip-models").firstMatch.isSelected, "the first topic stays picked")
    XCTAssertTrue(Driver.element(app, "chip-agents").firstMatch.isSelected, "the second topic is picked too")
    Driver.flip(app, "topic-sheet-only-mine")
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
    let only = Driver.element(again, "settings-only-my-topics").firstMatch
    Driver.reveal(again, only)
    XCTAssertEqual(only.value as? String, "1", "Settings shows Only my topics on: the same switch")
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
    tap(app, "settings-interest-marketing")
    XCTAssertTrue(Driver.element(app, "settings-interest-marketing").firstMatch.isSelected)
    tap(app, "settings-rerun-setup")
    step(app, "onboarding-language")
    tap(app, "onboarding-skip")
    let rerun = Driver.element(app, "settings-rerun-setup").firstMatch
    XCTAssertTrue(rerun.waitForExistence(timeout: 20), "Skip went back to Settings")
    let picked = Driver.element(app, "settings-interest-marketing").firstMatch
    XCTAssertTrue(Driver.reveal(app, picked), "the topic row is still there")
    XCTAssertTrue(picked.isSelected, "Skip kept the topics the reader had")
  }
}
