import XCTest

final class PapersJourneyTests: XCTestCase {
  private var savedPrefs = false

  override func setUp() {
    continueAfterFailure = false
    savedPrefs = false
  }

  override func tearDown() async throws {
    if savedPrefs { await Driver.resetPrefs() }
  }

  @MainActor
  private func launch(
    language: String = "en", keepCard: Bool = false, settings: Bool = false, tab: String = "today",
    keepPrefs: Bool = false, arguments: [String] = []
  ) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(\(language))", "-AppleLocale", language == "vi" ? "vi_VN" : "en_US",
      "-AIDR_FIXTURE", "appstore",
      "-aidr.ui.tab", tab,
      "-aidr.read.reset", "YES",
      "-aidr.ui.modelsFilterReset", "YES",
    ]
    if !keepPrefs { app.launchArguments += ["-aidr.ui.prefs", #"{"language":"\#(language)"}"#] }
    if !keepCard { app.launchArguments += ["-aidr.ui.paperCardReset", "YES"] }
    if settings { app.launchArguments += ["-aidr.ui.settings", "YES"] }
    app.launchArguments += arguments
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
  func testTheCardOpensThePaperAndEarlierPicks() {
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

    let earlier = element(app, "paper-archive-1")
    Driver.tap(app, earlier)
    XCTAssertTrue(
      Driver.poll(timeout: 10) { self.element(app, "paper-title").label.hasPrefix("Synthetic Practice Problems") },
      "the archive row opened the day before's paper")
    attachShot(app, "papers-paper-earlier-en")
    Driver.back(app)
    XCTAssertTrue(Driver.poll(timeout: 10) { self.element(app, "paper-title").label == title }, "Back returns to today's paper")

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
  private func chooseTimeline(_ app: XCUIApplication, _ mode: String, title: String) {
    let menu = element(app, "timeline-menu")
    XCTAssertTrue(menu.waitForExistence(timeout: 20), "the logo menu")
    menu.tap()
    var item = element(app, "timeline-\(mode)")
    let identified = item.waitForExistence(timeout: 3)
    if identified, !item.isHittable {
      _ = XCTWaiter.wait(
        for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: item)],
        timeout: 2)
    }
    // At the largest text size the identifier can sit on a row XCTest will not tap, while the
    // menu still shows a hittable button with the timeline's name.
    if !item.exists || !item.isHittable {
      let labeled = app.buttons.matching(NSPredicate(format: "label == %@", title)).firstMatch
      if labeled.waitForExistence(timeout: 2), labeled.isHittable || !item.exists {
        item = labeled
      }
    }
    XCTAssertTrue(item.waitForExistence(timeout: 5), "\(title) in the logo menu")
    // A tap while the scrolled page is still settling can be swallowed: the menu then stays open.
    // Tapping a row that is no longer in the tree fails the test outright, so only tap a hittable one.
    for _ in 0..<2 {
      guard item.exists else { break }
      _ = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: item)], timeout: 3)
      guard item.isHittable else { break }
      item.tap()
      let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: item)
      if XCTWaiter.wait(for: [closed], timeout: 3) == .completed { return }
    }
  }

  @MainActor
  func testTheLogoMenuSwitchesTodaysTimelineAndARelaunchKeepsIt() {
    savedPrefs = true
    let app = launch()
    XCTAssertTrue(Driver.waitForDigest(app), "Today opens on the news")
    XCTAssertEqual(element(app, "timeline-menu").label, "AI;DR, News")

    chooseTimeline(app, "papers", title: "Paper of the day")
    guard waitFor(app, "paper-title", "Papers did not show the paper of the day") else { return }
    XCTAssertTrue(element(app, "paper-title").label.hasPrefix("One Clip Is Enough"), "the newest pick")
    XCTAssertFalse(app.buttons["topic-menu"].exists, "the topics narrow the news only")
    XCTAssertTrue(Driver.reveal(app, element(app, "paper-archive-1")), "the earlier picks under it")
    attachShot(app, "today-timeline-papers-en")

    chooseTimeline(app, "models", title: "Model releases")
    guard waitFor(app, "models-screen", "Models did not show the releases") else { return }
    XCTAssertFalse(element(app, "digest-row-1").exists, "the brief is gone")
    attachShot(app, "today-timeline-models-en")
    app.terminate()

    let again = launch(keepPrefs: true)
    guard waitFor(again, "models-screen", "a relaunch did not keep Models", timeout: 45) else { return }
    chooseTimeline(again, "news", title: "News")
    XCTAssertTrue(Driver.waitForDigest(again), "News brings the brief back")
    XCTAssertTrue(again.buttons["topic-menu"].waitForExistence(timeout: 10), "and the topic button")
  }

  @MainActor
  func testTheTopicSheetOpensModelReleasesAndAReleaseOpensItsStory() {
    let app = launch()
    XCTAssertTrue(Driver.waitForDigest(app), "Today painted")
    Driver.openTopicSheet(app)
    let pick = element(app, "daily-pick-models")
    XCTAssertTrue(pick.waitForExistence(timeout: 5), "Daily picks in the topic sheet")
    attachShot(app, "papers-topic-sheet-en")
    tapInTopicSheet(app, pick)
    guard waitFor(app, "models-screen", "Model releases did not open") else { return }
    func release(_ kind: String) -> XCUIElement {
      app.descendants(matching: .any).matching(NSPredicate(
        format: "identifier BEGINSWITH 'model-release-' AND NOT (identifier BEGINSWITH 'model-release-story-') AND label CONTAINS %@",
        kind)).firstMatch
    }
    XCTAssertTrue(release("Open Weight").waitForExistence(timeout: 10), "an open-weight release")
    XCTAssertTrue(Driver.reveal(app, release("API")), "an API release")
    attachShot(app, "papers-models-en")

    // Owner's note on build 502: the timeline is one short row per release, and a tap opens the release.
    XCTAssertFalse(
      app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'model-release-story-'")).firstMatch.exists,
      "the timeline keeps the stories for the release's own screen")
    let fern = app.descendants(matching: .any).matching(NSPredicate(
      format: "identifier BEGINSWITH 'model-release-' AND label CONTAINS 'Fern-3'")).firstMatch
    XCTAssertTrue(fern.label.contains("2 models"), "a family of two sizes is one row: \(fern.label)")
    Driver.tap(app, fern)
    guard waitFor(app, "model-banner", "the release did not open") else { return }
    XCTAssertTrue(element(app, "model-banner").label.contains("fernlab"), "who released it")
    XCTAssertTrue(element(app, "model-specs-hf:fernlab/fern-3-8b").exists, "the specs its listing states")
    // Owner's note, build 544: the page on anyrouter.dev, when AnyRouter lists the model.
    XCTAssertTrue(element(app, "model-announcement-link").exists, "the lab's own post, when the server found one")
    XCTAssertTrue(element(app, "model-anyrouter-link").exists, "AnyRouter lists Fern-3-8B")
    XCTAssertEqual(element(app, "model-anyrouter-link").label, "AnyRouter")
    // The pills wear the logo of where they go, and say so to VoiceOver: AnyRouter, or the link and whose logo it is.
    XCTAssertTrue(element(app, "model-weights-link").label.hasPrefix("Weights"), "the weights pill: \(element(app, "model-weights-link").label)")
    attachShot(app, "papers-model-detail-logos-en")
    let results = element(app, "model-benchmarks-hf:fernlab/fern-3-8b")
    XCTAssertTrue(Driver.reveal(app, results), "the benchmarks its card states")
    XCTAssertTrue(
      results.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'ReasonBench' AND label CONTAINS '71.2'")).firstMatch.exists,
      "ReasonBench reads 71.2")
    attachShot(app, "papers-model-release-en")
    // A related story with a picture shows it as a thumbnail; one without keeps the text row and gets no box.
    let thumbs = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'model-release-story-thumb-'"))
    let storyRows = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'model-release-story-'"))
    XCTAssertTrue(Driver.reveal(app, storyRows.firstMatch), "the related stories")
    XCTAssertEqual(storyRows.count, 2, "both stories about Fern-3")
    XCTAssertEqual(thumbs.count, 1, "only the story with a picture gets a thumbnail")
    attachShot(app, "papers-model-detail-thumbnail-en")

    // Compare: pick another model, read the two side by side, and a gap stays a gap.
    Driver.tap(app, element(app, "model-compare"))
    let other = element(app, "compare-pick-hf:pebblestack/pebble-vision-2b")
    XCTAssertTrue(other.waitForExistence(timeout: 10), "the other models in the list")
    XCTAssertTrue(element(app, "compare-pick-api:quillworks/quill-swift").exists, "an API model can be picked too")
    XCTAssertFalse(element(app, "compare-pick-hf:fernlab/fern-3-8b").exists, "a model is not compared with itself")
    // The same filter as the Models list narrows who can be picked.
    element(app, "compare-filter-button").tap()
    guard waitFor(app, "models-filter-sheet", "Compare did not open the Models filter") else { return }
    tapInFilter(app, "models-filter-weights-closed")
    element(app, "models-filter-done").tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !self.element(app, "models-filter-sheet").exists }, "the filter closed")
    XCTAssertTrue(Driver.poll(timeout: 10) { !other.exists }, "an open-weight model is gone under Closed")
    XCTAssertTrue(element(app, "compare-pick-api:quillworks/quill-swift").waitForExistence(timeout: 10), "a closed model stays")
    XCTAssertEqual(element(app, "compare-filter-button").value as? String, "1 on")
    attachShot(app, "papers-model-compare-filter-en")
    element(app, "compare-filter-button").tap()
    guard waitFor(app, "models-filter-sheet", "Compare did not reopen the Models filter") else { return }
    element(app, "models-filter-reset").tap()
    element(app, "models-filter-done").tap()
    XCTAssertTrue(other.waitForExistence(timeout: 10), "Reset brings every model back")
    other.tap()
    guard waitFor(app, "compare-table", "the comparison did not open") else { return }
    let shared = element(app, "compare-row-reasonbench/accuracy")
    XCTAssertTrue(Driver.reveal(app, shared), "a benchmark both cards state")
    XCTAssertTrue(shared.label.contains("71.2") && shared.label.contains("58.9"), "both results: \(shared.label)")
    let lone = element(app, "compare-row-mathset/accuracy")
    XCTAssertTrue(Driver.reveal(app, lone), "a benchmark only one card states")
    XCTAssertTrue(lone.label.contains("64.5") && lone.label.contains("Not published"), "no number is made up: \(lone.label)")
    let context = element(app, "compare-row-context")
    XCTAssertTrue(Driver.reveal(app, context), "the spec rows")
    XCTAssertTrue(context.label.contains("128K") && context.label.contains("Not published"), "a spec one listing lacks: \(context.label)")
    attachShot(app, "papers-model-compare-en")
    element(app, "compare-done").tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !self.element(app, "compare-done").exists }, "Compare closed")

    // Every story about the release is listed, and one opens.
    let stories = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'model-release-story-'"))
    XCTAssertTrue(Driver.reveal(app, stories.firstMatch), "the related stories")
    XCTAssertEqual(stories.count, 2, "both stories about Fern-3")
    Driver.tap(app, stories.firstMatch)
    XCTAssertTrue(element(app, "story-headline").waitForExistence(timeout: 20), "the release opened its story")
  }

  @MainActor
  func testTheModelsTimelineFiltersToFlagshipAndShowsMoreHistory() {
    let app = launch()
    XCTAssertTrue(Driver.waitForDigest(app), "Today painted")
    Driver.openTopicSheet(app)
    let pick = element(app, "daily-pick-models")
    XCTAssertTrue(pick.waitForExistence(timeout: 5), "Daily picks in the topic sheet")
    tapInTopicSheet(app, pick)
    guard waitFor(app, "models-screen", "Model releases did not open") else { return }
    func row(_ name: String) -> XCUIElement {
      app.descendants(matching: .any).matching(NSPredicate(
        format: "identifier BEGINSWITH 'model-release-' AND label CONTAINS %@", name)).firstMatch
    }
    XCTAssertTrue(row("Tidecast").waitForExistence(timeout: 10), "the newest page lists every release")
    XCTAssertTrue(row("Quill Swift").exists)
    XCTAssertTrue(row("Quill Swift").label.contains("Flagship"), "a flagship row wears the badge: \(row("Quill Swift").label)")
    XCTAssertFalse(row("Tidecast").label.contains("Flagship"))
    XCTAssertFalse(row("Plover-Lite").exists, "older history waits behind Show more")

    XCTAssertFalse(element(app, "models-filter-all").exists, "the tabs are gone: the sliders button holds the filters")
    setModelsFilter(app) { self.tapInFilter(app, "models-filter-tier-flagship") }
    XCTAssertEqual(element(app, "models-filter-button").value as? String, "1 on", "the button counts the filters set")
    XCTAssertTrue(row("Marlin-2").waitForExistence(timeout: 10), "the flagship filter reaches back to an older flagship")
    XCTAssertTrue(row("Fern-3").exists && row("Quill Swift").exists)
    XCTAssertTrue(Driver.poll(timeout: 10) { !row("Tidecast").exists }, "no release that is not a flagship")
    XCTAssertFalse(row("Pebble-Vision").exists)
    XCTAssertFalse(row("Plover-Lite").exists)
    XCTAssertFalse(element(app, "models-show-more").exists, "the filter's history fits one page")
    attachShot(app, "papers-models-flagship-en")

    Driver.tap(app, element(app, "models-filter-clear"))
    XCTAssertTrue(row("Tidecast").waitForExistence(timeout: 10), "Reset brings every release back")
    let more = element(app, "models-show-more")
    XCTAssertTrue(Driver.reveal(app, more), "Show more ends the list")
    Driver.tap(app, more)
    let older = row("Plover-Lite")
    XCTAssertTrue(Driver.reveal(app, older), "the second page adds an older release")
    XCTAssertTrue(row("Marlin-2").exists || Driver.reveal(app, row("Marlin-2")), "and the one before it")
    XCTAssertTrue(Driver.poll(timeout: 10) { !more.exists }, "Show more goes when there is no more history")
    attachShot(app, "papers-models-history-en")
  }

  @MainActor
  private func openModels(_ app: XCUIApplication) -> Bool {
    XCTAssertTrue(Driver.waitForDigest(app), "Today painted")
    chooseTimeline(app, "models", title: "Model releases")
    return waitFor(app, "models-screen", "Models did not show the releases")
  }

  /// Daily picks sit under the topics. The sheet opens half high, so scroll that list. A drag at the
  /// window's edge can dismiss the sheet instead, and the row then vanishes from the tree.
  @MainActor
  private func tapInTopicSheet(_ app: XCUIApplication, _ pick: XCUIElement) {
    let sheet = element(app, "topic-sheet")
    for _ in 0..<8 where !(pick.exists && pick.isHittable) { sheet.swipeUp() }
    XCTAssertTrue(pick.exists && pick.isHittable, "the daily pick never came into view")
    pick.tap()
  }

  /// Opens the Models filter from the sliders button, lets `change` set what it sets, and closes it.
  @MainActor
  private func setModelsFilter(_ app: XCUIApplication, _ change: () -> Void) {
    element(app, "models-filter-button").tap()
    guard waitFor(app, "models-filter-sheet", "the sliders button did not open the Models filter") else { return }
    XCTAssertFalse(element(app, "settings-done").exists, "it is the Models filter, not the Settings sheet")
    change()
    element(app, "models-filter-done").tap()
    XCTAssertTrue(Driver.poll(timeout: 10) { !self.element(app, "models-filter-sheet").exists }, "the filter closed")
  }

  /// A chip in the filter sheet: the sheet opens half high, so a swipe up grows it and scrolls to the chip.
  @MainActor
  private func tapInFilter(_ app: XCUIApplication, _ id: String, swipes: Int = 4) {
    let target = element(app, id)
    XCTAssertTrue(target.waitForExistence(timeout: 10), "\(id) in the Models filter")
    for _ in 0..<swipes where !target.isHittable { element(app, "models-filter-sheet").swipeUp() }
    target.tap()
  }

  @MainActor
  private func modelRow(_ app: XCUIApplication, _ name: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(
      format: "identifier BEGINSWITH 'model-release-' AND label CONTAINS %@", name)).firstMatch
  }

  @MainActor
  func testTheModelsFilterNarrowsByLabWeightsContextAndSizeOnTheServer() {
    savedPrefs = true
    let app = launch()
    guard openModels(app) else { return }
    XCTAssertFalse(element(app, "settings-button").exists, "the sliders button on Models is the filter, not Settings")
    XCTAssertTrue((element(app, "models-filter-button").value as? String ?? "").isEmpty, "no filter, no count")

    setModelsFilter(app) { self.tapInFilter(app, "models-filter-lab-fernlab") }
    XCTAssertTrue(modelRow(app, "Fern-3").waitForExistence(timeout: 10), "the lab's release")
    XCTAssertTrue(Driver.poll(timeout: 10) { !self.modelRow(app, "Quill Swift").exists }, "no other lab")
    XCTAssertEqual(element(app, "models-filter-button").value as? String, "1 on")
    Driver.tap(app, element(app, "models-filter-clear"))
    XCTAssertTrue(modelRow(app, "Quill Swift").waitForExistence(timeout: 10), "Reset brings the other labs back")

    setModelsFilter(app) {
      self.tapInFilter(app, "models-filter-weights-closed")
      self.tapInFilter(app, "models-filter-context-k200")
    }
    XCTAssertTrue(modelRow(app, "Marlin-2").waitForExistence(timeout: 10), "a closed model with 200K reaches back past the first page")
    XCTAssertTrue(modelRow(app, "Quill Swift").exists)
    XCTAssertFalse(modelRow(app, "Tidecast").exists, "32K is under 200K")
    XCTAssertFalse(modelRow(app, "Fern-3").exists, "Fern-3 is open weight")
    XCTAssertEqual(element(app, "models-filter-button").value as? String, "2 on")
    attachShot(app, "models-filter-closed-200k-en")
    Driver.tap(app, element(app, "models-filter-clear"))

    setModelsFilter(app) { self.tapInFilter(app, "models-filter-size-small") }
    XCTAssertTrue(modelRow(app, "Plover-Lite").waitForExistence(timeout: 10), "under 10B reaches the older small model")
    XCTAssertTrue(modelRow(app, "Pebble-Vision").exists && modelRow(app, "Fern-3").exists)
    XCTAssertFalse(modelRow(app, "Quill Swift").exists, "no stated size, so not under 10B")
  }

  /// Every lab shown, among them names as wide as a phone: nothing in the sheet may pass the window's edges.
  @MainActor
  private func assertModelsFilterFitsTheWindow(_ name: String, system: [String]) {
    savedPrefs = true
    let app = launch(arguments: ["-aidr.ui.fixtureManyLabs", "YES"] + system)
    defer { app.terminate() }
    guard openModels(app) else { return }
    element(app, "models-filter-button").tap()
    guard waitFor(app, "models-filter-sheet", "\(name): the sliders button did not open the Models filter") else { return }
    var outside: [String] = []
    func check(_ ids: [String]) {
      let window = app.windows.firstMatch.frame
      for id in ids {
        let target = element(app, id)
        guard target.exists else {
          outside.append("\(id) is missing")
          continue
        }
        let frame = target.frame
        if frame.minX < window.minX - 1 || frame.maxX > window.maxX + 1 {
          outside.append("\(id) \(frame) is not inside the window \(window)")
        }
      }
    }
    tapInFilter(app, "models-filter-labs-more", swipes: 12)
    let last = "models-filter-lab-willowmereresearchwillowmereai"
    guard waitFor(app, last, "\(name): Show all labs did not add the last lab", timeout: 10) else { return }
    Thread.sleep(forTimeInterval: 1)
    check([
      "models-filter-done", "models-filter-reset", "models-filter-tier-all", "models-filter-tier-flagship",
      "models-filter-lab-fernlab", "models-filter-lab-marrowfielduniversitycentreforartificialintelligenceresearch", last,
      "models-filter-labs-more", "models-filter-weights-any", "models-filter-weights-closed",
    ])
    attachShot(app, "models-filter-all-labs-\(name)")
    if !outside.isEmpty { failWithScreen(app, "models-filter-\(name)", "\(name): " + outside.joined(separator: "; ")) }
  }

  @MainActor
  func testTheModelsFilterStaysInsideTheWindowWithEveryLabShown() {
    assertModelsFilterFitsTheWindow("default", system: [])
  }

  @MainActor
  func testTheModelsFilterStaysInsideTheWindowAtTheLargestTextSize() {
    assertModelsFilterFitsTheWindow(
      "ax5", system: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
  }

  @MainActor
  func testTheModelsListingStaysEnglishInVietnamese() {
    savedPrefs = true
    let app = launch(language: "vi")
    XCTAssertTrue(Driver.waitForDigest(app), "Today painted")
    chooseTimeline(app, "models", title: "Model releases")
    guard waitFor(app, "models-screen", "Models did not show the releases") else { return }
    XCTAssertFalse(element(app, "models-header").exists, "the Model releases heading is gone")
    XCTAssertFalse(app.staticTexts["Back to December 2026"].exists, "the back-to line is gone")
    let more = element(app, "models-show-more")
    XCTAssertTrue(Driver.reveal(app, more), "Show more ends the list")
    XCTAssertEqual(more.label, "Show more")
    XCTAssertTrue(element(app, "models-credit").label.hasPrefix("History from"), "the Epoch AI credit is English")
    let vietnamese = app.descendants(matching: .any).matching(NSPredicate(
      format: "label CONTAINS 'Xem thêm' OR label CONTAINS 'Tháng' OR label CONTAINS 'Lịch sử' OR label CONTAINS 'Model mới'"))
    XCTAssertEqual(vietnamese.count, 0, "no Vietnamese text on the listing")
  }

  @MainActor
  func testTheModelsFilterSheetSpeaksVietnameseButKeepsModelTerms() {
    savedPrefs = true
    let app = launch(language: "vi")
    guard openModels(app) else { return }
    element(app, "models-filter-button").tap()
    guard waitFor(app, "models-filter-sheet", "the sliders button did not open the Models filter") else { return }
    XCTAssertEqual(element(app, "models-filter-reset").label, "Đặt lại")
    XCTAssertEqual(element(app, "models-filter-done").label, "Xong")
    XCTAssertTrue(element(app, "models-filter-tier-flagship").label == "Flagship", "a model term stays English")
    XCTAssertTrue(element(app, "models-filter-weights-open").label == "Open Weight")
    attachShot(app, "models-filter-sheet-vi")
  }

  @MainActor
  func testAReleaseHidesWhatItLacksInVietnamese() {
    savedPrefs = true
    let app = launch(language: "vi")
    XCTAssertTrue(Driver.waitForDigest(app), "Today painted")
    chooseTimeline(app, "models", title: "Model releases")
    guard waitFor(app, "models-screen", "Models did not show the releases") else { return }
    let quill = app.descendants(matching: .any).matching(NSPredicate(
      format: "identifier BEGINSWITH 'model-release-' AND label CONTAINS 'Quill Swift'")).firstMatch
    Driver.tap(app, quill)
    guard waitFor(app, "model-banner", "the release did not open") else { return }
    let specs = element(app, "model-specs-api:quillworks/quill-swift")
    XCTAssertTrue(specs.exists, "the specs its listing states")
    XCTAssertFalse(
      app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Chưa công bố'")).firstMatch.exists,
      "owner's note, build 544: a spec the listing lacks is left out, not written as Chưa công bố")
    XCTAssertFalse(element(app, "model-anyrouter-link").exists, "AnyRouter does not list Quill Swift")
    XCTAssertFalse(element(app, "model-announcement-link").exists, "no post found, no link")
    XCTAssertTrue(Driver.reveal(app, element(app, "model-stories-empty")), "no story, said plainly")
    XCTAssertFalse(element(app, "model-benchmarks-empty").exists, "no benchmark, no section")
    XCTAssertFalse(app.staticTexts["Benchmark"].exists, "no benchmark, no heading")
    attachShot(app, "papers-model-release-empty-vi")
  }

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

  /// A summary past four lines ended in an ellipsis with no way to read the rest.
  /// The largest text size cuts the fixture's Vietnamese line.
  @MainActor
  func testACutVietnameseSummaryOpensInPlaceInVietnamese() {
    savedPrefs = true
    let app = launch(
      language: "vi",
      arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
    chooseTimeline(app, "papers", title: "Paper of the day")
    guard waitFor(app, "paper-tldr", "today's pick has a Vietnamese explainer") else { return }
    let summary = element(app, "paper-tldr")
    let more = element(app, "paper-abstract-more")
    XCTAssertTrue(Driver.reveal(app, more), "a cut summary has Read more")
    let label = summary.label
    let cut = summary.frame.height
    XCTAssertEqual(more.label, "Đọc thêm")
    Driver.tap(app, more)
    XCTAssertTrue(Driver.poll(timeout: 5) { summary.frame.height > cut + 1 }, "the summary grew in place")
    XCTAssertEqual(summary.label, label, "the same Vietnamese text")
    attachShot(app, "papers-summary-open-vi")
    XCTAssertTrue(Driver.reveal(app, more), "Show less under the whole summary")
    XCTAssertEqual(more.label, "Thu gọn")
  }

  /// TestFlight 524: a trending paper with no news or models ended at its
  /// abstract, and the paper could only be read in a web sheet. It now opens in
  /// the app, and more papers sit under it. Served by the fixture, so no network.
  @MainActor
  private func openTrendingListing(_ app: XCUIApplication, _ row: String) -> Bool {
    chooseTimeline(app, "papers", title: "Paper of the day")
    guard waitFor(app, "paper-title", "Papers did not show the paper of the day") else { return false }
    let trending = element(app, row)
    XCTAssertTrue(Driver.reveal(app, trending), "the trending list under the pick has \(row)")
    Driver.tap(app, trending)
    return waitFor(app, "paper-listing-title", "the trending row did not open its paper")
  }

  @MainActor
  func testATrendingPaperWithNothingRelatedStillOffersMorePapersAndOpensInTheReader() {
    let app = launch()
    guard openTrendingListing(app, "paper-trending-1") else { return }
    XCTAssertFalse(element(app, "paper-news-1").exists || element(app, "paper-model-1").exists, "this paper has no news or models")
    XCTAssertTrue(Driver.reveal(app, element(app, "paper-more-1")), "more papers under a paper with nothing related")
    attachShot(app, "papers-listing-more-en")
    let abstract = element(app, "paper-listing-abstract")
    XCTAssertTrue(abstract.exists, "Abstract keeps its own button")
    XCTAssertEqual(abstract.label, "Abstract", "both languages use the English word, got: \(abstract.label)")

    Driver.tap(app, element(app, "paper-listing-open"))
    guard waitFor(app, "paper-pdf-view", "the reader did not open the PDF", timeout: 30) else { return }
    XCTAssertTrue(
      Driver.poll(timeout: 10) { self.element(app, "paper-pdf-page").label == "Page 1 of 3" },
      "the page position, got: \(element(app, "paper-pdf-page").label)")
    XCTAssertTrue(element(app, "paper-pdf-browser").exists, "Open in browser")
    XCTAssertTrue(element(app, "paper-pdf-share").exists, "Share")
    attachShot(app, "papers-pdf-reader-en")

    element(app, "paper-pdf-done").tap()
    XCTAssertTrue(
      Driver.poll(timeout: 10) { self.element(app, "paper-listing-title").exists && !self.element(app, "paper-pdf-view").exists },
      "Done returns to the paper")

    Driver.tap(app, element(app, "paper-listing-open"))
    XCTAssertTrue(element(app, "paper-pdf-view").waitForExistence(timeout: 10), "reopening shows the PDF again")
  }

  @MainActor
  func testAPDFThatWillNotDownloadShowsWhyAndAWayToRetryOrLeave() {
    let app = launch()
    guard openTrendingListing(app, "paper-trending-2") else { return }
    Driver.tap(app, element(app, "paper-listing-open"))
    guard waitFor(app, "paper-pdf-retry", "a failed PDF shows no retry button", timeout: 30) else { return }
    XCTAssertTrue(element(app, "paper-pdf-failed-browser").exists, "and a way out to the browser")
    XCTAssertTrue(element(app, "paper-pdf-browser").exists, "the toolbar still has Open in browser")
    attachShot(app, "papers-pdf-error-en")

    element(app, "paper-pdf-retry").tap()
    XCTAssertTrue(element(app, "paper-pdf-retry").waitForExistence(timeout: 15), "Try again ran and failed again, not a dead end")
    element(app, "paper-pdf-done").tap()
    XCTAssertTrue(waitFor(app, "paper-listing-title", "Done returns to the paper"))
  }
}
