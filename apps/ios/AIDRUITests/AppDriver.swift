import UIKit
import XCTest

@MainActor
enum Driver {
  static let defaultPrefs = "<7b7d>"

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

  static func heroPlaysVideo(_ app: XCUIApplication) -> Bool {
    let hero = element(app, "story-hero")
    return hero.exists && ["Play video", "Phát video"].contains(hero.label)
  }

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

  @MainActor
  static func openTopicSheet(_ app: XCUIApplication) {
    let sheet = element(app, "topic-sheet").firstMatch
    XCTAssertTrue(poll(timeout: 10) { !sheet.exists }, "the topic sheet stayed up")
    let button = app.buttons["topic-menu"].firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: 10), "topic button")
    button.tap()
    XCTAssertTrue(sheet.waitForExistence(timeout: 10), "topic sheet")
  }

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
    // A test that saved Vietnamese leaves the app in Vietnamese here.
    let confirm = app.buttons.matching(NSPredicate(format: "label IN %@", ["Reset", "Khôi phục"])).firstMatch
    if confirm.waitForExistence(timeout: 5) { confirm.tap() }
    Thread.sleep(forTimeInterval: 1)
    app.terminate()
  }

  @MainActor
  static func closeTopicSheet(_ app: XCUIApplication) {
    let done = element(app, "topic-sheet-done").firstMatch
    XCTAssertTrue(done.waitForExistence(timeout: 5), "Done on the topic sheet")
    done.tap()
    let sheet = element(app, "topic-sheet").firstMatch
    XCTAssertTrue(poll(timeout: 10) { !sheet.exists }, "Done closed the topic sheet")
  }

  @MainActor
  static func flip(_ app: XCUIApplication, _ id: String) {
    let row = element(app, id).firstMatch
    func inView() -> Bool {
      guard row.exists, row.isHittable else { return false }
      let middle = row.frame.midY
      return middle > 150 && middle < app.windows.firstMatch.frame.height - 120
    }
    func sheet() -> String { element(app, "topic-sheet").firstMatch.exists ? "open" : "closed" }
    guard row.waitForExistence(timeout: 10) else { return XCTFail("\(id) switch is missing, the topic sheet is \(sheet())") }
    for _ in 0..<8 where !inView() { nudge(app) }
    guard inView() else { return XCTFail("\(id) switch never came into view, the topic sheet is \(sheet())") }
    let before = row.value as? String
    row.coordinate(withNormalizedOffset: CGVector(dx: 0.94, dy: 0.5)).tap()
    XCTAssertTrue(poll(timeout: 5) { (row.value as? String) != before }, "\(id) flipped")
  }

  static func onScreen(_ app: XCUIApplication, _ id: String) -> XCUIElement? {
    let window = app.windows.firstMatch.frame
    return app.descendants(matching: .any).matching(identifier: id).allElementsBoundByIndex.first { element in
      let frame = element.frame
      return element.exists && element.isHittable && frame.minX >= window.minX - 1 && frame.maxX <= window.maxX + 1
        && frame.midY > window.minY && frame.midY < window.maxY
    }
  }

  /// True once the element is hittable and its frame is the same on two reads in a row.
  static func settle(_ element: XCUIElement, timeout: TimeInterval = 20) -> Bool {
    var last = CGRect.null
    return poll(timeout: timeout) {
      guard element.exists, element.isHittable else {
        last = .null
        return false
      }
      defer { last = element.frame }
      return element.frame == last
    }
  }

  static func poll(timeout: TimeInterval, _ condition: () -> Bool) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      if condition() { return true }
      Thread.sleep(forTimeInterval: 0.4)
    }
    return condition()
  }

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

  static func storyKey(_ label: String) -> String {
    let story = label.components(separatedBy: " · ").first ?? label
    return story.replacingOccurrences(of: #"^\d+, "#, with: "", options: .regularExpression)
  }

  static func digestLabels(_ app: XCUIApplication) -> [String] {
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

  @discardableResult
  static func reveal(_ app: XCUIApplication, _ element: XCUIElement, maxSteps: Int = 30) -> Bool {
    let height = app.windows.firstMatch.frame.height
    let sheet = Driver.element(app, "topic-sheet").firstMatch
    func clear() -> Bool {
      guard element.exists, element.isHittable else { return false }
      let middle = element.frame.midY
      return middle > (sheet.exists ? 90 : 150) && middle < height - 120
    }
    for step in 0..<maxSteps {
      if clear() {
        Thread.sleep(forTimeInterval: 0.4)
        if clear() { return true }
      }
      if sheet.exists {
        // A drag down closes the topic sheet once its list sits at the top, so inside it the list only moves up.
        nudge(app)
      } else if element.exists, !element.frame.isEmpty {
        nudge(app, down: element.frame.midY <= height / 2)
      } else if step < 10 {
        app.swipeUp()
      } else {
        app.swipeDown()
      }
    }
    return clear()
  }

  static func tap(_ app: XCUIApplication, _ element: XCUIElement) {
    reveal(app, element)
    element.tap()
  }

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

  static func openArchive(_ app: XCUIApplication, segment: String, label: String = "Archive") {
    openTab(app, label)
    let button = element(app, "archive-segment-\(segment)")
    if button.waitForExistence(timeout: 20) { button.tap() }
  }

  static func openSearch(_ app: XCUIApplication, label: String = "Search") {
    openTab(app, label)
  }

  static func back(_ app: XCUIApplication) {
    let button = app.navigationBars.buttons.element(boundBy: 0)
    if button.waitForExistence(timeout: 5) { button.tap() }
  }

  static func nudge(_ app: XCUIApplication, down: Bool = false) {
    let window = app.windows.firstMatch
    let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: down ? 0.45 : 0.7))
    let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: down ? 0.7 : 0.45))
    start.press(forDuration: 0.05, thenDragTo: end)
  }

  static func brightness(_ shot: XCUIScreenshot) -> Double {
    guard let image = shot.image.cgImage else { return -1 }
    return brightness(of: image)
  }

  static func backgroundBrightness(_ shot: XCUIScreenshot) -> Double {
    guard let image = shot.image.cgImage,
      let margin = image.cropping(to: CGRect(x: 0, y: 0, width: max(1, image.width / 100), height: image.height))
    else { return -1 }
    return brightness(of: margin)
  }

  private static func brightness(of image: CGImage) -> Double {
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

  static func thumbprint(_ shot: XCUIScreenshot, side: Int = 12) -> [Double] {
    guard let image = shot.image.cgImage else { return [] }
    var pixels = [UInt8](repeating: 0, count: side * side * 4)
    let space = CGColorSpaceCreateDeviceRGB()
    pixels.withUnsafeMutableBytes { buffer in
      let context = CGContext(
        data: buffer.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      context?.interpolationQuality = .high
      context?.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
    }
    var out: [Double] = []
    out.reserveCapacity(side * side * 3)
    var i = 0
    while i < pixels.count {
      out.append(Double(pixels[i]) / 255)
      out.append(Double(pixels[i + 1]) / 255)
      out.append(Double(pixels[i + 2]) / 255)
      i += 4
    }
    return out
  }

  static func gap(_ a: [Double], _ b: [Double]) -> Double {
    guard !a.isEmpty, a.count == b.count else { return 1 }
    return zip(a, b).map { abs($0 - $1) }.reduce(0, +) / Double(a.count)
  }
}

extension XCTestCase {
  @MainActor
  func attachShot(_ app: XCUIApplication, _ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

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
