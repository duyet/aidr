import XCTest

/// Real taps and gestures with user-observable results: what a reader sees
/// after the gesture, not only that a screen rendered. English only; the
/// content is live, so assertions compare the screen with itself before and
/// after, never with fixed text.
final class InteractionTests: XCTestCase {
  /// Set by a test that saves reader prefs; tearDown puts the defaults back so
  /// no later test inherits a look.
  private var savedPrefs = false

  override func setUp() {
    continueAfterFailure = false
    savedPrefs = false
  }

  override func tearDown() async throws {
    if savedPrefs { await Driver.resetPrefs() }
  }

  @MainActor
  private func launchToday(uiPrefs: String? = nil) -> XCUIApplication {
    XCUIDevice.shared.appearance = .light
    let app = Driver.app(uiPrefs: uiPrefs)
    app.launch()
    if !Driver.waitForDigest(app) {
      failWithScreen(app, "interaction-today", "digest row 1 never appeared")
    }
    Thread.sleep(forTimeInterval: 2)
    return app
  }

  // MARK: Story

  @MainActor
  func testTappingADigestRowOpensItsStory() {
    let app = launchToday()
    Driver.row(app, 1).tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "story screen")
    let headline = Driver.element(app, "story-headline")
    XCTAssertTrue(headline.waitForExistence(timeout: 10), "story headline")
    XCTAssertFalse(headline.label.isEmpty, "the story shows its headline")
    XCTAssertFalse(Driver.row(app, 1).isHittable, "the story covers the digest")
    attachShot(app, "interaction-story-open")
  }

  /// A long press previews the story over its menu; Open goes to the story.
  @MainActor
  func testLongPressingADigestRowOffersItsStory() {
    let app = launchToday()
    Driver.row(app, 1).press(forDuration: 1.2)
    let open = app.buttons["Open"]
    guard open.waitForExistence(timeout: 10) else {
      return failWithScreen(app, "interaction-peek", "no menu after a long press on digest row 1")
    }
    // The like may be left over from an earlier test on this simulator.
    XCTAssertTrue(app.buttons["Like"].exists || app.buttons["Unlike"].exists, "Like")
    XCTAssertTrue(app.buttons["Share"].exists, "Share")
    XCTAssertTrue(app.buttons["Copy link"].exists, "Copy link")
    attachShot(app, "interaction-peek-menu")
    open.tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "story screen")
  }

  /// Opening a story and coming back leaves the list where the reader left it.
  @MainActor
  func testBackReturnsToTheSameScrollPosition() {
    let app = launchToday()
    Driver.nudge(app)
    Thread.sleep(forTimeInterval: 1)
    guard let rank = (1...8).first(where: {
      let r = Driver.row(app, $0)
      return r.exists && r.isHittable && r.frame.minY > 170
    }) else {
      return failWithScreen(app, "interaction-scroll", "no digest row is on screen after scrolling")
    }
    let target = Driver.row(app, rank)
    let before = target.frame.minY
    target.tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "story screen")
    Thread.sleep(forTimeInterval: 1)
    Driver.back(app)
    XCTAssertTrue(target.waitForExistence(timeout: 10), "the row is back")
    Thread.sleep(forTimeInterval: 1)
    XCTAssertEqual(target.frame.minY, before, accuracy: 40, "scroll position after back")
  }

  /// Share opens the system share sheet over the story.
  @MainActor
  func testShareButtonOpensTheShareSheet() {
    let app = launchToday()
    Driver.row(app, 1).tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "story screen")
    // Share sits on the line above the sources: one tap opens the system share sheet.
    let share = app.buttons.matching(identifier: "story-share").firstMatch
    guard share.waitForExistence(timeout: 15) else {
      return failWithScreen(app, "interaction-share", "Share button missing from the story page")
    }
    for _ in 0..<6 where !share.isHittable { app.swipeUp() }
    share.tap()
    let sheet = Driver.poll(timeout: 15) {
      app.otherElements["ActivityListView"].exists
        || app.navigationBars["UIActivityContentView"].exists
        || app.buttons["Copy"].exists
        || !share.isHittable
    }
    Thread.sleep(forTimeInterval: 1)
    attachShot(app, "interaction-share-sheet")
    XCTAssertTrue(sheet, "the share sheet did not open")
  }

  // MARK: Today

  /// Today's topic sheet holds the topics. Opens it and returns its topic chips
  /// (not "All topics").
  @MainActor
  private func openTopicMenu(_ app: XCUIApplication) -> XCUIElementQuery {
    Driver.openTopicSheet(app)
    return app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'chip-' AND identifier != 'chip-all'"))
  }

  /// With "Only my topics" on, a topic narrows All stories and the brief stays
  /// whole (#1325). All topics turns the switch off and keeps the topic, which
  /// still moves stories up.
  @MainActor
  func testOnlyMyTopicsNarrowsTheListButNotTheBrief() {
    savedPrefs = true
    let app = launchToday()
    let brief = Driver.digestLabels(app)
    XCTAssertFalse(brief.isEmpty, "digest rows")
    Driver.openTopicSheet(app)
    Driver.element(app, "today-mode-ranked").tap()
    XCTAssertTrue(Driver.element(app, "ranked-row-1").waitForExistence(timeout: 20), "ranked list")
    let all = Driver.digestLabels(app)
    _ = openTopicMenu(app)
    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)
    // The count, not the labels: the live feed can refresh mid-test and add a "↑" mark to a row.
    XCTAssertTrue(Driver.poll(timeout: 5) { Driver.digestLabels(app).count == all.count }, "the switch alone hides nothing")
    var picked: String?
    for i in 0..<4 {
      let chips = openTopicMenu(app)
      XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 10), "topic items")
      guard i < chips.count, chips.element(boundBy: i).exists else {
        Driver.closeTopicSheet(app)
        break
      }
      let id = chips.element(boundBy: i).identifier
      // The sheet scrolls: a topic under the medium detent is scrolled to.
      Driver.tap(app, chips.element(boundBy: i))
      XCTAssertTrue(Driver.element(app, "topic-sheet").firstMatch.exists, "a topic keeps the sheet open")
      Driver.closeTopicSheet(app)
      if Driver.poll(timeout: 5, { Driver.digestLabels(app) != all }) {
        picked = id
        attachShot(app, "interaction-only-my-topics")
        break
      }
      // One topic at a time: unpick it before the next try.
      _ = openTopicMenu(app)
      Driver.tap(app, Driver.element(app, id).firstMatch)
      Driver.closeTopicSheet(app)
    }
    guard let picked else { return XCTFail("no topic narrowed All stories with Only my topics on") }

    // The brief is the same for everyone, topics or not.
    Driver.openTopicSheet(app)
    Driver.element(app, "today-mode-brief").tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { Driver.digestLabels(app).count == brief.count }, "the brief stays whole")

    // All topics turns the switch off and keeps the topic.
    _ = openTopicMenu(app)
    Driver.element(app, "chip-all").tap()
    XCTAssertTrue(Driver.element(app, picked).firstMatch.isSelected, "All topics keeps the reader's topic")
    Driver.closeTopicSheet(app)
    XCTAssertTrue(Driver.poll(timeout: 5) { app.buttons["topic-menu"].label == "All topics" }, "every story shows again")
  }

  /// "Load earlier day" under the brief adds the day before.
  @MainActor
  func testLoadEarlierDay() {
    savedPrefs = true
    let app = launchToday()
    let chips = openTopicMenu(app)
    XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 10), "topic items")
    // With Only my topics on, the topic with the fewest stories today (its
    // chip ends with the count) leaves the least to scroll past.
    func count(_ label: String) -> Int { Int(label.split { !$0.isNumber }.last ?? "") ?? Int.max }
    guard let fewest = chips.allElementsBoundByIndex.min(by: { count($0.label) < count($1.label) }) else {
      return XCTFail("no topic chip")
    }
    Driver.tap(app, fewest)
    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)
    Driver.tap(app, Driver.element(app, "earlier-more"))
    let day = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH 'earlier-day-'")).firstMatch
    XCTAssertTrue(day.waitForExistence(timeout: 30), "the earlier day")
    attachShot(app, "interaction-earlier-day")
  }

  /// Pulling the list down refreshes in place: no offline note, content stays.
  @MainActor
  func testPullToRefreshKeepsFreshContent() {
    let app = launchToday()
    let window = app.windows.firstMatch
    let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
    let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
    start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 1)
    Thread.sleep(forTimeInterval: 6)
    XCTAssertTrue(Driver.row(app, 1).exists, "the digest survives a refresh")
    XCTAssertTrue(Driver.element(app, "day-header").exists, "day header")
    XCTAssertFalse(Driver.element(app, "offline-note").exists, "refresh reported a failure")
    attachShot(app, "interaction-pull-to-refresh")
  }

  /// Each tab keeps its own state while another tab is open.
  @MainActor
  func testTabsKeepTheirState() {
    savedPrefs = true
    let app = launchToday()

    // Today: a filter. (Scroll position is covered by the back test: scrolling
    // here would shrink the tab bar.) Topics leave the brief whole (#1325), so
    // the filter is a topic with Only my topics on, over All stories.
    Driver.openTopicSheet(app)
    Driver.element(app, "today-mode-ranked").tap()
    XCTAssertTrue(Driver.element(app, "ranked-row-1").waitForExistence(timeout: 20), "ranked list")
    let all = Driver.settledLabels(app)
    let chips = openTopicMenu(app)
    XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 10), "topic items")
    // The topic with the fewest stories today (its chip ends with the count),
    // so the list surely narrows, and one story at least, so it keeps rows.
    func count(_ label: String) -> Int { Int(label.split { !$0.isNumber }.last ?? "") ?? Int.max }
    guard let fewest = chips.allElementsBoundByIndex.filter({ count($0.label) > 0 })
      .min(by: { count($0.label) < count($1.label) })
    else { return XCTFail("no topic chip with stories") }
    Driver.tap(app, fewest)
    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)
    XCTAssertTrue(Driver.poll(timeout: 5) { Driver.digestLabels(app) != all }, "the topic narrows All stories")
    let filtered = Driver.settledLabels(app)

    // Calendar: one month back.
    Driver.openArchive(app, segment: "calendar")
    XCTAssertTrue(Driver.element(app, "calendar-grid").waitForExistence(timeout: 30), "calendar grid")
    let previous = app.buttons["calendar-previous"]
    XCTAssertTrue(Driver.poll(timeout: 30) { previous.exists && previous.isEnabled }, "previous month enabled")
    let thisMonth = Driver.element(app, "calendar-month").label
    previous.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { Driver.element(app, "calendar-month").label != thisMonth }, "month changed")
    let lastMonth = Driver.element(app, "calendar-month").label

    // A visit to the Feed tab, then back to Calendar and Today.
    Driver.openTab(app, "Feed")
    Thread.sleep(forTimeInterval: 2)
    Driver.openArchive(app, segment: "calendar")
    XCTAssertTrue(Driver.element(app, "calendar-month").waitForExistence(timeout: 10), "calendar again")
    XCTAssertEqual(Driver.element(app, "calendar-month").label, lastMonth, "Calendar keeps its month")

    Driver.openTab(app, "Today")
    guard Driver.poll(timeout: 10, { !Driver.digestLabels(app).isEmpty }) else {
      return failWithScreen(app, "interaction-tabs-today", "Today shows no digest rows after returning to it")
    }
    // Two views of the same filtered list, built to different depths, so one holds the other.
    let afterLabels = Driver.settledLabels(app)
    // By story, not whole label: a row's age, rank mark or sources count moves over the two minutes this test takes.
    let after = Driver.storyKeys(afterLabels)
    let before = Driver.storyKeys(filtered)
    XCTAssertTrue(
      after.isSubset(of: before) || before.isSubset(of: after),
      "Today keeps its filter: \(after.symmetricDifference(before))")
    XCTAssertNotEqual(after, Driver.storyKeys(all), "Today is still filtered")
    attachShot(app, "interaction-tabs-today")
  }

  // MARK: Settings

  /// Dark appearance and the largest text size, picked in the sheet, show on
  /// Today behind it: the screen turns dark and a digest row grows taller.
  @MainActor
  func testDarkAppearanceAndLargerTextShowOnToday() {
    savedPrefs = true
    let app = launchToday(uiPrefs: "{}")
    let light = Driver.brightness(app.screenshot())
    XCTAssertGreaterThan(light, 0.6, "the default look is light")
    let rowBefore = Driver.row(app, 1).frame.height
    let headerBefore = Driver.element(app, "day-header").frame.height

    let aa = app.buttons["settings-button"]
    XCTAssertTrue(aa.waitForExistence(timeout: 10), "Aa button")
    aa.tap()
    let display = Driver.element(app, "settings-row-display")
    XCTAssertTrue(display.waitForExistence(timeout: 20), "Display & text row")
    display.tap()
    let dark = Driver.element(app, "settings-appearance-dark")
    XCTAssertTrue(dark.waitForExistence(timeout: 20), "dark swatch")
    dark.tap()
    XCTAssertTrue(dark.isSelected, "dark swatch selected")
    Thread.sleep(forTimeInterval: 1)
    XCTAssertLessThan(Driver.brightness(app.screenshot()), 0.35, "the sheet turns dark")

    // The slider only shows once the row's "Match iPhone" switch is off; it is on by default.
    let match = Driver.element(app, "settings-text-system")
    let slider = Driver.element(app, "settings-text-size")
    XCTAssertTrue(Driver.reveal(app, match), "match iPhone text size toggle")
    // The switch sits at the trailing end of the row; tap it again if the first tap missed.
    for _ in 0..<3 where !slider.exists {
      match.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
      _ = slider.waitForExistence(timeout: 3)
    }
    XCTAssertTrue(slider.exists, "the slider appears when matching is off")
    guard Driver.reveal(app, slider) else { return failWithScreen(app, "interaction-slider", "text size slider never scrolled into view") }
    // Drag the thumb to the right end, as a reader does. The slider's value is the
    // step index (0...5), so the last step is "5"; its position property is not reliable.
    // The title row above names the step: "XXX large".
    let largest = app.staticTexts["XXX large"]
    func atEnd() -> Bool { slider.exists && (slider.value as? String) == "5" }
    func thumbOffset() -> CGVector {
      let step = Double((slider.value as? String) ?? "") ?? 0
      return CGVector(dx: 0.03 + 0.94 * step / 5, dy: 0.5)
    }
    for attempt in 0..<9 where !atEnd() {
      // A drag can scroll the sheet, so bring the slider back before each try.
      guard Driver.reveal(app, slider) else { break }
      switch attempt % 3 {
      case 0:
        slider.adjust(toNormalizedSliderPosition: 1.0)
      case 1:
        slider.coordinate(withNormalizedOffset: thumbOffset())
          .press(forDuration: 0.3, thenDragTo: slider.coordinate(withNormalizedOffset: CGVector(dx: 1.2, dy: 0.5)))
      default:
        slider.swipeRight()
      }
      Thread.sleep(forTimeInterval: 1.5)
    }
    attachShot(app, "interaction-settings-dark-large")
    if !atEnd() {
      return failWithScreen(app, "interaction-text-size", "the text size slider never reached the largest step")
    }
    // The title row above the slider names the step.
    Driver.reveal(app, largest)
    XCTAssertTrue(largest.exists, "the row names the largest step")

    // The Done button sits in the sheet's navigation bar; swiping down here would dismiss the sheet.
    let done = app.buttons.matching(identifier: "settings-done").firstMatch
    XCTAssertTrue(done.waitForExistence(timeout: 10), "Done button")
    done.tap()
    XCTAssertTrue(Driver.row(app, 1).waitForExistence(timeout: 10), "Today after Done")
    Thread.sleep(forTimeInterval: 2)
    XCTAssertLessThan(Driver.brightness(app.screenshot()), 0.35, "Today is dark")
    let rowAfter = Driver.row(app, 1).frame.height
    let headerAfter = Driver.element(app, "day-header").frame.height
    let sizes = XCTAttachment(string: "row \(rowBefore) -> \(rowAfter), header \(headerBefore) -> \(headerAfter)")
    sizes.name = "interaction-text-size-frames"
    sizes.lifetime = .keepAlways
    add(sizes)
    attachShot(app, "interaction-today-dark-large")
    XCTAssertTrue(
      rowAfter > rowBefore || headerAfter > headerBefore,
      "larger text must grow Today: row \(rowBefore) -> \(rowAfter), header \(headerBefore) -> \(headerAfter)")
  }

}
