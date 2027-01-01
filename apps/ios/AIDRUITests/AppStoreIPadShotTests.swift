import UIKit
import XCTest

/// Today on the 13 inch iPad, portrait then landscape, one pair per language.
/// App Review requires that size once the app runs on iPad. The iPhone shots are the wrong size.
final class AppStoreIPadShotTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor
  func testEnglish() { shoot(language: "en", locale: "en_US") }

  @MainActor
  func testVietnamese() { shoot(language: "vi", locale: "vi_VN") }

  /// Not for the store: the grid further down, and Today in Split View panes.
  @MainActor
  func testReviewLayouts() {
    let app = open(language: "en", locale: "en_US")
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 2)
    // A swipe during the turn does nothing, and the shot would then show the top again.
    let more = app.descendants(matching: .any)["more-header"]
    let low = app.frame.height * 0.6
    for _ in 0..<5 where !more.exists || more.frame.minY > low {
      app.swipeUp()
      Thread.sleep(forTimeInterval: 1)
    }
    XCTAssertTrue(more.exists && more.frame.minY <= low, "Today did not scroll to More today")
    Thread.sleep(forTimeInterval: 3)
    attachUpright(app, "review-landscape-scrolled")
    XCUIDevice.shared.orientation = .portrait
    Thread.sleep(forTimeInterval: 1)
    attachUpright(app, "review-portrait-scrolled")
    app.terminate()
    XCUIDevice.shared.orientation = .landscapeLeft
    for pane in ["375", "678", "981"] {
      let split = open(language: "en", locale: "en_US", extra: ["-aidr.ui.pane", pane])
      attachUpright(split, "review-split-\(pane)")
      split.terminate()
    }
    XCUIDevice.shared.orientation = .portrait
  }

  /// Not for the store: every other screen on the 13 inch iPad, in both orientations.
  @MainActor
  func testReviewScreens() {
    for orientation in [UIDeviceOrientation.portrait, .landscapeLeft] {
      XCUIDevice.shared.orientation = orientation
      let side = orientation == .portrait ? "portrait" : "landscape"
      for tab in ["feed", "weeks", "calendar", "search"] {
        let app = Driver.app(tab: tab)
        app.launchArguments += ["-AIDR_FIXTURE", "live"]
        app.launch()
        Thread.sleep(forTimeInterval: 10)
        attachUpright(app, "review-\(tab)-\(side)")
        if tab == "feed" {
          // The choice is saved and shared with Today, so it goes back to Automatic.
          for style in ["list", "automatic"] {
            Driver.element(app, "today-feed-style").firstMatch.tap()
            let choice = Driver.element(app, "today-feed-style-\(style)").firstMatch
            XCTAssertTrue(choice.waitForExistence(timeout: 10), "no \(style) in the layout menu on Feed")
            choice.tap()
            Thread.sleep(forTimeInterval: 2)
            if style == "list" { attachUpright(app, "review-feed-list-\(side)") }
          }
          app.swipeUp()
          Thread.sleep(forTimeInterval: 4)
          attachUpright(app, "review-feed-story-\(side)")
        }
        app.terminate()
      }
      let app = open(language: "en", locale: "en_US")
      Driver.row(app, 1).tap()
      XCTAssertTrue(Driver.element(app, "story-headline").firstMatch.waitForExistence(timeout: 20), "the story did not open")
      Thread.sleep(forTimeInterval: 3)
      attachUpright(app, "review-story-\(side)")
      app.swipeUp()
      Thread.sleep(forTimeInterval: 2)
      attachUpright(app, "review-story-end-\(side)")
      app.terminate()
      // The choice is saved, so the last one puts Today back on the news.
      let today = open(language: "en", locale: "en_US")
      for timeline in ["models", "papers", "news"] {
        Driver.element(today, "timeline-menu").firstMatch.tap()
        let choice = Driver.element(today, "timeline-\(timeline)").firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 10), "no \(timeline) in the timeline menu")
        choice.tap()
        Thread.sleep(forTimeInterval: 6)
        if timeline != "news" { attachUpright(today, "review-\(timeline)-\(side)") }
      }
      today.terminate()
    }
    XCUIDevice.shared.orientation = .portrait
  }

  @MainActor
  private func shoot(language: String, locale: String) {
    let app = open(language: language, locale: locale)
    XCUIDevice.shared.orientation = .portrait
    attachUpright(app, "\(language)-01-today")
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 1)
    attachUpright(app, "\(language)-02-today-landscape")
    XCUIDevice.shared.orientation = .portrait
  }

  @MainActor
  private func open(language: String, locale: String, extra: [String] = []) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments += [
      "-AppleLanguages", "(\(language))", "-AppleLocale", locale,
      "-AIDR_FIXTURE", "live",
      "-aidr.ui.shareReset", "YES",
      "-aidr.read.reset", "YES",
      "-aidr.ui.tab", "today",
    ] + extra
    app.launch()
    if !Driver.waitForDigest(app, timeout: 45) {
      failWithScreen(app, "ipad-\(language)", "the live digest never appeared")
    }
    Thread.sleep(forTimeInterval: 3)
    return app
  }

  /// `app.screenshot()` cuts a landscape iPad down to the portrait frame and leaves it lying on
  /// its side. This takes the whole screen and turns it upright.
  @MainActor
  private func attachUpright(_ app: XCUIApplication, _ name: String) {
    let image = XCUIScreen.main.screenshot().image
    let landscape = app.frame.width > app.frame.height
    let turn = landscape && image.size.width < image.size.height
    let size = turn ? CGSize(width: image.size.height, height: image.size.width) : image.size
    let format = UIGraphicsImageRendererFormat()
    format.scale = image.scale
    format.opaque = true
    let upright = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
      if turn {
        context.cgContext.translateBy(x: 0, y: size.height)
        context.cgContext.rotate(by: -.pi / 2)
      }
      image.draw(at: .zero)
    }
    let shot = XCTAttachment(data: upright, uniformTypeIdentifier: "public.png")
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
