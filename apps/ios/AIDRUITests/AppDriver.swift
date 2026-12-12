import UIKit
import XCTest

/// Shared helpers for the interaction and performance tests. The journey
/// tests keep their own private copies; this file is only for the two new ones.
@MainActor
enum Driver {
  /// Reader prefs {} as plist data for the "aidr.prefs" key (all defaults).
  static let defaultPrefs = "<7b7d>"

  /// English, default prefs for this launch only, opening on `tab` (nil: the
  /// app's own launch tab, Feed). `offline` fails every API call as with no
  /// connection, so the app paints from its disk snapshot and the picture cache.
  /// `uiPrefs` (JSON) replaces the prefs through the app's own launch hook
  /// instead, which is the one that lets the test change and save them.
  static func app(offline: Bool = false, uiPrefs: String? = nil, tab: String? = "today") -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.read.reset", "YES"]
    if let tab { app.launchArguments += ["-aidr.ui.tab", tab] }
    if let uiPrefs {
      app.launchArguments += ["-aidr.ui.prefs", uiPrefs, "-aidr.notify.enabled", "YES", "-aidr.ui.notifyAuth", "authorized"]
    } else {
      app.launchArguments += ["-aidr.prefs", defaultPrefs]
    }
    if offline { app.launchEnvironment["AIDR_OFFLINE"] = "1" }
    return app
  }

  static func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
    app.descendants(matching: .any)[id]
  }

  /// The shown story's hero is a video's poster: a tap opens the viewer on the video.
  static func heroPlaysVideo(_ app: XCUIApplication) -> Bool {
    let hero = element(app, "story-hero")
    return hero.exists && ["Play video", "Phát video"].contains(hero.label)
  }

  /// The shown story has a video, behind its picture or as the hero itself.
  static func heroHasVideo(_ app: XCUIApplication) -> Bool {
    let hero = element(app, "story-hero")
    return heroPlaysVideo(app)
      || (hero.exists && ["Open pictures and videos", "Xem ảnh và video"].contains(hero.label))
  }

  static func row(_ app: XCUIApplication, _ rank: Int) -> XCUIElement {
    element(app, "digest-row-\(rank)")
  }

  static func waitForDigest(_ app: XCUIApplication, timeout: TimeInterval = 60) -> Bool {
    row(app, 1).waitForExistence(timeout: timeout)
  }

  /// Taps Today's topic button once the sheet of the last choice is gone: a
  /// tap during its dismissal opens nothing.
  @MainActor
  static func openTopicSheet(_ app: XCUIApplication) {
    let sheet = element(app, "topic-sheet").firstMatch
    XCTAssertTrue(poll(timeout: 10) { !sheet.exists }, "the topic sheet stayed up")
    let button = app.buttons["topic-menu"].firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: 10), "topic button")
    button.tap()
    XCTAssertTrue(sheet.waitForExistence(timeout: 10), "topic sheet")
  }

  /// Puts the default prefs back through the app's own Reset button, for a
  /// test that saved prefs a later launch would read: the look, the topics,
  /// "Only my topics" and Today's timeline.
  @MainActor
  static func resetPrefs() {
    let app = XCUIApplication()
    app.launchArguments = [
      "-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-aidr.ui.settings", "YES", "-aidr.notify.enabled", "YES",
      "-aidr.ui.notifyAuth", "authorized",
    ]
    app.launch()
    let reset = element(app, "settings-reset")
    guard element(app, "settings-preset-ios").waitForExistence(timeout: 45) else { return }
    for _ in 0..<12 where !(reset.exists && reset.isHittable) { app.swipeUp() }
    if reset.exists { reset.tap() }
    Thread.sleep(forTimeInterval: 1)
    app.terminate()
  }

  /// Done on the topic sheet: a topic or All topics keeps it open, since
  /// the reader may pick more than one.
  @MainActor
  static func closeTopicSheet(_ app: XCUIApplication) {
    let done = element(app, "topic-sheet-done").firstMatch
    XCTAssertTrue(done.waitForExistence(timeout: 5), "Done on the topic sheet")
    done.tap()
    let sheet = element(app, "topic-sheet").firstMatch
    XCTAssertTrue(poll(timeout: 10) { !sheet.exists }, "Done closed the topic sheet")
  }

  /// Flips the switch with `id` ("Only my topics" in the topic sheet or
  /// Settings). A tap on a toggle's label does not flip it, so this taps the
  /// trailing edge of the row, where the switch sits.
  @MainActor
  static func flip(_ app: XCUIApplication, _ id: String) {
    let row = element(app, id).firstMatch
    XCTAssertTrue(row.waitForExistence(timeout: 10), "\(id) switch")
    reveal(app, row)
    let before = row.value as? String
    row.coordinate(withNormalizedOffset: CGVector(dx: 0.94, dy: 0.5)).tap()
    XCTAssertTrue(poll(timeout: 5) { (row.value as? String) != before }, "\(id) flipped")
  }

  /// The element with `id` that lies inside the window and takes a tap, if
  /// one does. Pages off to the side carry the same identifiers.
  static func onScreen(_ app: XCUIApplication, _ id: String) -> XCUIElement? {
    let window = app.windows.firstMatch.frame
    return app.descendants(matching: .any).matching(identifier: id).allElementsBoundByIndex.first { element in
      let frame = element.frame
      return element.exists && element.isHittable && frame.minX >= window.minX - 1 && frame.maxX <= window.maxX + 1
        && frame.midY > window.minY && frame.midY < window.maxY
    }
  }

  /// Polls `condition` until it holds or `timeout` passes.
  static func poll(timeout: TimeInterval, _ condition: () -> Bool) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      if condition() { return true }
      Thread.sleep(forTimeInterval: 0.4)
    }
    return condition()
  }

  /// The story rows' labels once two reads 0.8 s apart agree, so a list that is
  /// still animating or loading is not taken for the final one.
  static func settledLabels(_ app: XCUIApplication, timeout: TimeInterval = 10) -> [String] {
    var last = digestLabels(app)
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      Thread.sleep(forTimeInterval: 0.8)
      let now = digestLabels(app)
      if now == last, !now.isEmpty { return now }
      last = now
    }
    return last
  }

  /// A story row's label without what moves while a test runs: its rank, and
  /// the meta line's age with everything after it (rank mark, Trending, liked).
  /// What is left is the story: title, summary and topic.
  static func storyKey(_ label: String) -> String {
    let story = label.components(separatedBy: " · ").first ?? label
    return story.replacingOccurrences(of: #"^\d+, "#, with: "", options: .regularExpression)
  }

  /// The labels of the story rows that exist right now: the AI;DR digest and
  /// the ranked list. A category filter can empty the digest, so the ranked
  /// rows count too, and each story keeps its rank, so rows match by prefix.
  static func digestLabels(_ app: XCUIApplication) -> [String] {
    // One snapshot of the tree: a live query can lose a row between counting and reading it.
    guard let root = try? app.snapshot() else { return [] }
    var labels: [String] = []
    var pending: [any XCUIElementSnapshot] = [root]
    while let node = pending.popLast() {
      if node.identifier.hasPrefix("digest-row-") || node.identifier.hasPrefix("ranked-row-") {
        labels.append(node.label)
      }
      pending.append(contentsOf: node.children.reversed())
    }
    return labels
  }

  /// Scrolls the screen until `element` sits clear of the bars, so a tap or a
  /// drag on it has a valid activation point. Scans up, then down, until the
  /// element exists, then nudges it by short drags (a swipe's fling carries
  /// it past). True when it got there.
  @discardableResult
  static func reveal(_ app: XCUIApplication, _ element: XCUIElement, maxSteps: Int = 30) -> Bool {
    let height = app.windows.firstMatch.frame.height
    func clear() -> Bool {
      guard element.exists, element.isHittable else { return false }
      let middle = element.frame.midY
      return middle > 150 && middle < height - 120
    }
    for step in 0..<maxSteps {
      if clear() {
        // Let the scroll settle, then confirm it is still clear.
        Thread.sleep(forTimeInterval: 0.4)
        if clear() { return true }
      }
      if element.exists, !element.frame.isEmpty {
        // On screen but under a bar or off the edge: drag it toward the middle.
        nudge(app, down: element.frame.midY <= height / 2)
      } else if step < 10 {
        app.swipeUp()
      } else {
        app.swipeDown()
      }
    }
    return clear()
  }

  /// Reveals `element` and taps it.
  static func tap(_ app: XCUIApplication, _ element: XCUIElement) {
    reveal(app, element)
    element.tap()
  }

  /// Taps a tab by its visible label. Tab buttons carry the SF Symbol name as
  /// identifier. After a scroll down, iOS 26 shrinks the tab bar to one pill
  /// holding only the selected tab. A screen already at its top cannot scroll
  /// up to bring it back, so tap the pill, as a reader does, and fall back to
  /// swiping down.
  static func openTab(_ app: XCUIApplication, _ label: String) {
    let tab = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    for attempt in 0..<4 where !tab.waitForExistence(timeout: 2) {
      let pill = app.tabBars.buttons.firstMatch
      if attempt.isMultiple(of: 2), pill.exists { pill.tap() } else { app.swipeDown() }
    }
    if tab.waitForExistence(timeout: 20) {
      tab.tap()
    } else {
      app.buttons[label].firstMatch.tap()
    }
  }

  /// Opens the Archive tab and picks `segment` ("weeks" or "calendar").
  /// `label` is the tab's name in the app's language ("Archive" / "Lưu trữ").
  static func openArchive(_ app: XCUIApplication, segment: String, label: String = "Archive") {
    openTab(app, label)
    let button = element(app, "archive-segment-\(segment)")
    if button.waitForExistence(timeout: 20) { button.tap() }
  }

  /// Opens the Search tab. The field sits in the tab bar or the navigation bar
  /// by iOS version; callers use `app.searchFields.firstMatch`.
  static func openSearch(_ app: XCUIApplication, label: String = "Search") {
    openTab(app, label)
  }

  /// The story screen's back button: the first button of the navigation bar.
  static func back(_ app: XCUIApplication) {
    let button = app.navigationBars.buttons.element(boundBy: 0)
    if button.waitForExistence(timeout: 5) { button.tap() }
  }

  /// Drags the list up (or down) by about a quarter of the window from the left
  /// margin, where no row starts a navigation.
  static func nudge(_ app: XCUIApplication, down: Bool = false) {
    let window = app.windows.firstMatch
    let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: down ? 0.45 : 0.7))
    let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: down ? 0.7 : 0.45))
    start.press(forDuration: 0.05, thenDragTo: end)
  }

  /// Distinct colors, 4 bits per channel, in a screenshot. A drawn picture
  /// holds hundreds; text on paper and the gray placeholder tile hold a few dozen.
  static func colorCount(_ shot: XCUIScreenshot) -> Int {
    guard let image = shot.image.cgImage else { return 0 }
    let width = image.width
    let height = image.height
    var pixels = [UInt8](repeating: 0, count: width * height * 4)
    let space = CGColorSpaceCreateDeviceRGB()
    pixels.withUnsafeMutableBytes { buffer in
      let context = CGContext(
        data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      context?.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    }
    var seen = Set<Int>()
    for offset in stride(from: 0, to: pixels.count, by: 4) {
      seen.insert(Int(pixels[offset] >> 4) << 8 | Int(pixels[offset + 1] >> 4) << 4 | Int(pixels[offset + 2] >> 4))
    }
    return seen.count
  }

  /// Mean brightness of a screenshot, 0 (black) to 1 (white), by drawing it
  /// into one pixel.
  static func brightness(_ shot: XCUIScreenshot) -> Double {
    guard let image = shot.image.cgImage else { return -1 }
    var pixel = [UInt8](repeating: 0, count: 4)
    let space = CGColorSpaceCreateDeviceRGB()
    pixel.withUnsafeMutableBytes { buffer in
      let context = CGContext(
        data: buffer.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      context?.interpolationQuality = .medium
      context?.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
    }
    return (0.299 * Double(pixel[0]) + 0.587 * Double(pixel[1]) + 0.114 * Double(pixel[2])) / 255
  }
}

extension XCTestCase {
  /// Keeps a screenshot for the CI artifact. Names carry no quotes or slashes.
  @MainActor
  func attachShot(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

  /// A failure with the screen and the accessibility tree attached.
  @MainActor
  func failWithScreen(_ app: XCUIApplication, _ name: String, _ message: String) {
    attachShot(app, "failure-\(name)")
    let tree = XCTAttachment(string: app.debugDescription)
    tree.name = "failure-tree-\(name)"
    tree.lifetime = .keepAlways
    add(tree)
    XCTFail(message)
  }
}
