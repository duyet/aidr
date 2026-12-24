import XCTest

final class InteractionTests: XCTestCase {
  private static let galleryStoryID = "f1a00003c0ffee03"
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

  @MainActor
  func testLongPressingADigestRowOffersItsStory() {
    openFromMenu(launchToday(), row: 1)
  }

  @MainActor
  func testLongPressingAGalleryLeadRowOffersItsStory() {
    openFromMenu(launchGalleryFixture(lead: Self.galleryStoryID), row: 1)
  }

  @MainActor
  func testLongPressingAGalleryRowBelowTheLeadOffersItsStory() {
    openFromMenu(launchGalleryFixture(lead: nil), row: 2)
  }

  @MainActor
  private func launchGalleryFixture(lead: String?) -> XCUIApplication {
    XCUIDevice.shared.appearance = .light
    let app = Driver.app()
    app.launchArguments += ["-AIDR_FIXTURE", "appstore", "-aidr.ui.fixtureGallery", "YES"]
    if let lead { app.launchArguments += ["-aidr.ui.fixtureLead", lead] }
    app.launch()
    if !Driver.waitForDigest(app) {
      failWithScreen(app, "interaction-gallery-today", "digest row 1 never appeared")
    }
    Thread.sleep(forTimeInterval: 2)
    return app
  }

  @MainActor
  private func openFromMenu(_ app: XCUIApplication, row: Int) {
    let digest = Driver.row(app, row)
    XCTAssertTrue(digest.waitForExistence(timeout: 10), "digest row \(row)")
    if row > 1 { XCTAssertTrue(Driver.reveal(app, digest), "digest row \(row) never reached the screen") }
    // The live lead is a tall row with a large picture that loads after the row appears. A press on a row that is
    // still laying out can end before the menu comes up and then counts as a tap, so press once the row is hittable
    // and its frame has stopped moving.
    XCTAssertTrue(Driver.settle(digest), "digest row \(row) never became hittable and still")
    // The lead's picture fills the middle. Press the title, so a late image under the finger cannot turn the hold into a tap.
    digest.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.86)).press(forDuration: 2)
    let open = app.buttons["Open"]
    guard open.waitForExistence(timeout: 10) else {
      let opened = Driver.element(app, "story-screen").exists
      return failWithScreen(
        app, "interaction-peek",
        "no menu after a long press on digest row \(row)" + (opened ? ": the press opened the story instead" : ""))
    }
    XCTAssertTrue(app.buttons["Like"].exists || app.buttons["Unlike"].exists, "Like")
    XCTAssertTrue(app.buttons["Share"].exists, "Share")
    XCTAssertTrue(app.buttons["Copy link"].exists, "Copy link")
    XCTAssertFalse(Driver.element(app, "story-screen").exists, "the press alone must not open the story")
    attachShot(app, "interaction-peek-menu")
    open.tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "story screen")
  }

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

  @MainActor
  func testShareButtonOpensTheShareSheet() {
    let app = launchToday()
    Driver.row(app, 1).tap()
    XCTAssertTrue(Driver.element(app, "story-screen").waitForExistence(timeout: 15), "story screen")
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

  @MainActor
  private func openTopicMenu(_ app: XCUIApplication) -> XCUIElementQuery {
    Driver.openTopicSheet(app)
    return app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'chip-' AND identifier != 'chip-all'"))
  }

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
    let only = Driver.element(app, "topic-sheet-only-mine").firstMatch
    XCTAssertTrue(only.waitForExistence(timeout: 10), "Only my topics switch")
    XCTAssertFalse(only.isEnabled, "with no topic followed, the switch has nothing to keep and cannot be turned on")
    Driver.closeTopicSheet(app)
    var picked: String?
    for i in 0..<4 {
      let chips = openTopicMenu(app)
      XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 10), "topic items")
      guard i < chips.count, chips.element(boundBy: i).exists else {
        Driver.closeTopicSheet(app)
        break
      }
      let id = chips.element(boundBy: i).identifier
      Driver.tap(app, chips.element(boundBy: i))
      XCTAssertTrue(Driver.element(app, "topic-sheet").firstMatch.exists, "a topic keeps the sheet open")
      Driver.flip(app, "topic-sheet-only-mine")
      Driver.closeTopicSheet(app)
      if Driver.poll(timeout: 5, { Driver.digestLabels(app) != all }) {
        picked = id
        attachShot(app, "interaction-only-my-topics")
        break
      }
      _ = openTopicMenu(app)
      Driver.tap(app, Driver.element(app, id).firstMatch)
      Driver.closeTopicSheet(app)
    }
    guard let picked else { return XCTFail("no topic narrowed All stories with Only my topics on") }

    Driver.openTopicSheet(app)
    Driver.element(app, "today-mode-brief").tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { Driver.digestLabels(app).count == brief.count }, "the brief stays whole")

    _ = openTopicMenu(app)
    Driver.element(app, "chip-all").tap()
    XCTAssertTrue(Driver.element(app, picked).firstMatch.isSelected, "Clear filter keeps the reader's topic")
    XCTAssertTrue(
      Driver.poll(timeout: 5) { !Driver.element(app, "chip-all").firstMatch.exists },
      "nothing is filtered now, so there is nothing to clear")
    Driver.closeTopicSheet(app)
    XCTAssertTrue(Driver.poll(timeout: 5) { app.buttons["topic-menu"].label == "All topics" }, "every story shows again")
  }

  @MainActor
  func testTheDisplaySheetOffersOnlyChoicesThatChangeThePage() {
    savedPrefs = true
    let app = launchToday()
    func count(_ label: String) -> Int { Int(label.split { !$0.isNumber }.last ?? "") ?? 0 }
    func isOn(_ element: XCUIElement) -> Bool { (element.value as? String) == "1" }

    let chips = openTopicMenu(app)
    XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 10), "topic items")
    attachShot(app, "interaction-display-sheet")

    // The live edition decides which state this is. A topic with no story today waits behind More topics; when every
    // topic has a story today there is nothing to fold away and the row is absent (DESIGN.md, "Topic sheet").
    let more = Driver.element(app, "topics-more").firstMatch
    let folds = more.exists
    if folds {
      for chip in chips.allElementsBoundByIndex {
        XCTAssertGreaterThan(count(chip.label), 0, "\(chip.identifier) has no story today, so it waits behind More topics")
      }
      Driver.tap(app, more)
      XCTAssertTrue(Driver.poll(timeout: 5) { chips.count == 17 }, "More topics opens in place, \(chips.count) topics")
      XCTAssertTrue(Driver.element(app, "topic-sheet").firstMatch.exists, "More topics keeps the sheet open")
    } else {
      XCTAssertTrue(Driver.poll(timeout: 5) { chips.count == 17 }, "with no More topics row all 17 topics are shown, \(chips.count) are")
      for chip in chips.allElementsBoundByIndex {
        XCTAssertGreaterThan(count(chip.label), 0, "\(chip.identifier) shows no story count, yet nothing is folded away")
      }
    }
    let offered = chips.allElementsBoundByIndex
    XCTAssertEqual(offered.count, 17, "every topic the reader can pick is offered")
    XCTAssertEqual(Set(offered.map(\.identifier)).count, 17, "each topic once")
    for chip in offered {
      XCTAssertFalse(chip.isSelected, "\(chip.identifier) is picked on a fresh install")
    }
    let withStories = offered.map { count($0.label) > 0 }
    XCTAssertTrue(withStories.contains(true), "no topic has a story today")
    XCTAssertEqual(
      withStories, withStories.sorted { $0 && !$1 }, "topics with a story today come first: \(offered.map(\.label))")

    let only = Driver.element(app, "topic-sheet-only-mine").firstMatch
    XCTAssertTrue(only.waitForExistence(timeout: 10), "Only my topics switch")
    XCTAssertFalse(only.isEnabled, "Only my topics is offered with no topic to keep")
    XCTAssertFalse(isOn(only), "Only my topics reads on with no topic to keep")
    XCTAssertFalse(Driver.element(app, "chip-all").firstMatch.exists, "Clear filter is offered with nothing filtered")

    let whole = Driver.element(app, "digest-count-16").firstMatch
    XCTAssertTrue(whole.exists, "the brief's length (today's brief has more than 8 rows)")
    XCTAssertTrue(whole.label.hasPrefix("All"), "the last length is the whole brief, got \(whole.label)")
    let rows = count(whole.label)
    XCTAssertTrue((9...16).contains(rows), "the whole brief is \(rows) rows")
    if rows <= 12 {
      XCTAssertFalse(Driver.element(app, "digest-count-12").firstMatch.exists, "12 is offered over a \(rows)-row brief")
    }

    let tags = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'tag-'")).allElementsBoundByIndex
    XCTAssertLessThanOrEqual(tags.count, 6, "the sheet lists \(tags.count) tags")
    for tag in tags {
      XCTAssertGreaterThanOrEqual(count(tag.label), 2, "\(tag.identifier) keeps a single story")
    }

    let pick = Driver.element(app, "daily-pick-paper").firstMatch
    XCTAssertTrue(pick.exists, "Daily picks")
    XCTAssertFalse(pick.isSelected, "a daily pick is a page, not a choice")

    if let quiet = offered.last(where: { count($0.label) == 0 }) {
      let quietId = quiet.identifier
      Driver.tap(app, quiet)
      XCTAssertTrue(
        Driver.poll(timeout: 5) { Driver.element(app, quietId).firstMatch.isSelected }, "a topic with no story today can be picked")
      XCTAssertTrue(Driver.poll(timeout: 5) { only.isEnabled }, "following it unlocks Only my topics")
      Driver.tap(app, Driver.element(app, quietId).firstMatch)
      XCTAssertTrue(
        Driver.poll(timeout: 5) { !Driver.element(app, quietId).firstMatch.isSelected && !only.isEnabled },
        "unfollowing it locks the switch again")
    }
    if folds {
      Driver.tap(app, more)
      XCTAssertTrue(Driver.poll(timeout: 5) { chips.count < 17 }, "More topics folds the other topics away again")
    }

    guard let first = offered.first else { return XCTFail("no topic chip") }
    let id = first.identifier
    Driver.tap(app, first)
    XCTAssertTrue(Driver.poll(timeout: 5) { Driver.element(app, id).firstMatch.isSelected }, "the topic shows it is picked")
    XCTAssertTrue(Driver.poll(timeout: 5) { only.isEnabled }, "a followed topic unlocks Only my topics")
    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)

    _ = openTopicMenu(app)
    let clear = Driver.element(app, "chip-all").firstMatch
    XCTAssertTrue(clear.waitForExistence(timeout: 5), "Clear filter while Only my topics is on")
    XCTAssertTrue(isOn(only), "the switch stayed on")
    attachShot(app, "interaction-display-sheet-filtered")
    clear.tap()
    XCTAssertTrue(Driver.poll(timeout: 5) { !isOn(only) }, "Clear filter turns Only my topics off")
    XCTAssertTrue(Driver.element(app, id).firstMatch.isSelected, "Clear filter keeps the topic")
    XCTAssertTrue(Driver.poll(timeout: 5) { !clear.exists }, "Clear filter leaves once nothing is filtered")

    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)
    _ = openTopicMenu(app)
    Driver.tap(app, Driver.element(app, id).firstMatch)
    XCTAssertTrue(Driver.poll(timeout: 5) { !only.isEnabled && !isOn(only) }, "no topic followed: the switch is off again")
    Driver.closeTopicSheet(app)
    XCTAssertTrue(Driver.poll(timeout: 5) { app.buttons["topic-menu"].label == "All topics" }, "every story shows")
  }

  @MainActor
  func testLoadEarlierDay() {
    let app = launchToday()
    // Only-my-topics pulls older stories into the list and buries this button. Scroll the unfiltered day instead.
    let button = Driver.element(app, "earlier-more")
    var found = button.exists
    // The live day grows until midnight: 24 swipes did not reach the end of 165 stories.
    for _ in 0..<70 where !found {
      app.swipeUp(velocity: .fast)
      found = button.exists && !button.frame.isEmpty
    }
    XCTAssertTrue(found, "the earlier-day button never reached the list")
    Driver.tap(app, button)
    let day = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH 'earlier-day-'")).firstMatch
    XCTAssertTrue(day.waitForExistence(timeout: 30), "the earlier day")
    attachShot(app, "interaction-earlier-day")
  }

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

  @MainActor
  func testTabsKeepTheirState() {
    savedPrefs = true
    let app = launchToday()

    Driver.openTopicSheet(app)
    Driver.element(app, "today-mode-ranked").tap()
    XCTAssertTrue(Driver.element(app, "ranked-row-1").waitForExistence(timeout: 20), "ranked list")
    let all = Set(Driver.settledLabels(app).map(Driver.storyKey))
    let chips = openTopicMenu(app)
    XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 10), "topic items")
    func count(_ label: String) -> Int { Int(label.split { !$0.isNumber }.last ?? "") ?? Int.max }
    guard let fewest = chips.allElementsBoundByIndex.filter({ count($0.label) < Int.max })
      .min(by: { count($0.label) < count($1.label) })
    else { return XCTFail("no topic chip with stories") }
    Driver.tap(app, fewest)
    Driver.flip(app, "topic-sheet-only-mine")
    Driver.closeTopicSheet(app)
    func stories() -> Set<String> { Set(Driver.digestLabels(app).map(Driver.storyKey)) }
    XCTAssertTrue(Driver.poll(timeout: 5) { stories() != all }, "the topic narrows All stories")
    let filtered = Set(Driver.settledLabels(app).map(Driver.storyKey))
    let topicName = app.buttons["topic-menu"].label

    Driver.openArchive(app, segment: "calendar")
    XCTAssertTrue(Driver.element(app, "calendar-grid").waitForExistence(timeout: 30), "calendar grid")
    let previous = app.buttons["calendar-previous"]
    XCTAssertTrue(Driver.poll(timeout: 30) { previous.exists && previous.isEnabled }, "previous month enabled")
    let thisMonth = Driver.element(app, "calendar-month").label
    previous.tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { Driver.element(app, "calendar-month").label != thisMonth }, "month changed")
    let lastMonth = Driver.element(app, "calendar-month").label

    Driver.openTab(app, "Feed")
    Thread.sleep(forTimeInterval: 2)
    Driver.openArchive(app, segment: "calendar")
    XCTAssertTrue(Driver.element(app, "calendar-month").waitForExistence(timeout: 10), "calendar again")
    XCTAssertEqual(Driver.element(app, "calendar-month").label, lastMonth, "Calendar keeps its month")

    Driver.openTab(app, "Today")
    guard Driver.poll(timeout: 10, { !Driver.digestLabels(app).isEmpty }) else {
      return failWithScreen(app, "interaction-tabs-today", "Today shows no digest rows after returning to it")
    }
    XCTAssertEqual(app.buttons["topic-menu"].label, topicName, "Today keeps its topic")
    let after = Set(Driver.settledLabels(app).map(Driver.storyKey))
    // Older stories join the list while the test is on the other tabs, so the rows in reach can change.
    guard !after.isDisjoint(with: filtered) else {
      return failWithScreen(
        app, "interaction-tabs-today",
        "Today keeps its filter. Before: \(filtered.sorted()). After: \(after.sorted())")
    }
    XCTAssertNotEqual(after, all, "Today is still filtered")
    attachShot(app, "interaction-tabs-today")
  }

  // MARK: Settings

  @MainActor
  func testDarkAppearanceAndLargerTextShowOnToday() {
    savedPrefs = true
    let app = launchToday(uiPrefs: "{}")
    let light = Driver.backgroundBrightness(app.screenshot())
    XCTAssertGreaterThan(light, 0.6, "the default look is light")
    let rowBefore = Driver.row(app, 1).frame.height
    let headerBefore = Driver.element(app, "day-header").frame.height

    let aa = app.buttons["settings-button"]
    XCTAssertTrue(aa.waitForExistence(timeout: 10), "Aa button")
    aa.tap()
    let look = Driver.element(app, "settings-row-look")
    XCTAssertTrue(look.waitForExistence(timeout: 20), "Look row")
    look.tap()
    let dark = Driver.element(app, "settings-appearance-dark")
    XCTAssertTrue(dark.waitForExistence(timeout: 20), "dark swatch")
    dark.tap()
    XCTAssertTrue(dark.isSelected, "dark swatch selected")
    Thread.sleep(forTimeInterval: 1)
    XCTAssertLessThan(Driver.backgroundBrightness(app.screenshot()), 0.35, "the sheet turns dark")

    let match = Driver.element(app, "settings-text-system")
    let slider = Driver.element(app, "settings-text-size")
    XCTAssertTrue(Driver.reveal(app, match), "match iPhone text size toggle")
    for _ in 0..<3 where !slider.exists {
      match.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
      _ = slider.waitForExistence(timeout: 3)
    }
    XCTAssertTrue(slider.exists, "the slider appears when matching is off")
    guard Driver.reveal(app, slider) else { return failWithScreen(app, "interaction-slider", "text size slider never scrolled into view") }
    let largest = app.staticTexts["XXX large"]
    func atEnd() -> Bool { slider.exists && (slider.value as? String) == "5" }
    func thumbOffset() -> CGVector {
      let step = Double((slider.value as? String) ?? "") ?? 0
      return CGVector(dx: 0.03 + 0.94 * step / 5, dy: 0.5)
    }
    for attempt in 0..<9 where !atEnd() {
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
    Driver.reveal(app, largest)
    XCTAssertTrue(largest.exists, "the row names the largest step")

    let done = app.buttons.matching(identifier: "settings-done").firstMatch
    XCTAssertTrue(done.waitForExistence(timeout: 10), "Done button")
    done.tap()
    XCTAssertTrue(Driver.row(app, 1).waitForExistence(timeout: 10), "Today after Done")
    Thread.sleep(forTimeInterval: 2)
    XCTAssertLessThan(Driver.backgroundBrightness(app.screenshot()), 0.35, "Today is dark")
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
