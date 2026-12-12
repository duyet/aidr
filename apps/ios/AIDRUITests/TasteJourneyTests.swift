import XCTest

/// The taste test on the App Store fixture, opened from Settings > Interests:
/// a reader likes two stories, hides one and skips the rest, reads what the test
/// made of them, saves, and the topic they liked is one they follow. Reset puts
/// the phone back, so the next launch does not rank by this journey.
final class TasteJourneyTests: XCTestCase {
  /// The test saves topics that later launches read.
  private var savedPrefs = false

  override func setUp() {
    continueAfterFailure = false
    savedPrefs = false
  }

  override func tearDown() async throws {
    if savedPrefs { await Driver.resetPrefs() }
  }

  @MainActor
  private func launch() -> XCUIApplication {
    savedPrefs = true
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
      "-AIDR_FIXTURE", "appstore",
      "-aidr.ui.tab", "today",
      "-aidr.read.reset", "YES",
      "-aidr.ui.prefs", "{}",
      "-aidr.ui.settings", "YES",
    ]
    app.launch()
    return app
  }

  /// The deck's size, from "1 of 8" on the first card.
  @MainActor
  private func deckSize(_ app: XCUIApplication) -> Int {
    let label = Driver.element(app, "taste-progress").firstMatch.label
    return label.split(separator: " ").last.flatMap { Int($0) } ?? 0
  }

  /// Taps an answer and waits for the next card, or the result after the last.
  @MainActor
  private func answer(_ app: XCUIApplication, _ id: String) {
    let button = Driver.element(app, id).firstMatch
    guard button.waitForExistence(timeout: 10) else {
      return failWithScreen(app, id, "the taste test shows no \(id)")
    }
    let progress = Driver.element(app, "taste-progress").firstMatch
    let before = progress.label
    button.tap()
    // The progress line is gone after the last card; the result's Save is there instead.
    let moved = Driver.poll(timeout: 8) {
      guard progress.exists else { return Driver.element(app, "taste-save").firstMatch.exists }
      return progress.label != before
    }
    if !moved { failWithScreen(app, id, "the card did not move after \(id)") }
  }

  @MainActor
  func testAReaderLikesTwoStoriesHidesOneAndFollowsTheTopicTheyLiked() {
    let app = launch()
    guard Driver.element(app, "settings-done").firstMatch.waitForExistence(timeout: 45) else {
      return failWithScreen(app, "taste-settings", "the Settings sheet never appeared")
    }
    Driver.tap(app, Driver.element(app, "settings-row-interests").firstMatch)

    // The form draws its rows lazily: scroll down to the taste section, whose Reset row is
    // there before the deck is. Not to "Run setup again": it is the last row, under
    // a footer, and may never sit inside the band that `reveal` calls clear.
    let reset = Driver.element(app, "settings-reset-taste").firstMatch
    guard Driver.reveal(app, reset) else {
      return failWithScreen(app, "taste-section", "Interests never scrolled to the taste section")
    }
    // The taste row waits for the edition, then deals the deck.
    let redo = Driver.element(app, "settings-redo-taste").firstMatch
    guard redo.waitForExistence(timeout: 60) else {
      return failWithScreen(app, "taste-row", "Settings > Interests never offered the taste test")
    }
    Driver.tap(app, redo)
    guard Driver.element(app, "taste-card").firstMatch.waitForExistence(timeout: 20) else {
      return failWithScreen(app, "taste-card", "the taste test showed no card")
    }
    let total = deckSize(app)
    XCTAssertGreaterThanOrEqual(total, 6, "the deck holds at least six cards")
    attachShot(app, "taste-card")

    answer(app, "taste-like")
    answer(app, "taste-like")
    answer(app, "taste-hide")
    for _ in 3..<max(total, 3) { answer(app, "taste-skip") }

    let save = Driver.element(app, "taste-save").firstMatch
    guard save.waitForExistence(timeout: 10) else {
      return failWithScreen(app, "taste-result", "the taste test showed no result after the last card")
    }
    XCTAssertTrue(Driver.element(app, "taste-sentence").firstMatch.exists, "the result says what it read")
    let liked = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH %@", "taste-more-")).firstMatch
    guard liked.waitForExistence(timeout: 5) else {
      return failWithScreen(app, "taste-more", "two likes and one hide left no topic under More of")
    }
    let topic = String(liked.identifier.dropFirst("taste-more-".count))
    attachShot(app, "taste-result")
    save.tap()

    XCTAssertTrue(redo.waitForExistence(timeout: 20), "Interests came back")
    let row = Driver.element(app, "settings-interest-\(topic)").firstMatch
    XCTAssertTrue(Driver.reveal(app, row), "the topic's row is on screen")
    XCTAssertTrue(row.isSelected, "the liked topic \(topic) is one the reader follows now")

    Driver.tap(app, reset)
    XCTAssertTrue(reset.exists, "Reset what AI;DR learned is still there")
  }
}
