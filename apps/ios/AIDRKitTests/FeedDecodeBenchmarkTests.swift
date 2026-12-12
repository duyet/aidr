import AIDRKit
import XCTest

final class FeedDecodeBenchmarkTests: XCTestCase {
  func testFeedDecode() throws {
    let data = try Fixtures.data("feed-large")
    XCTAssertGreaterThan(data.count, 800_000, "the benchmark needs a feed the size the site serves now")
    let feed = try APIClient.decode(Feed.self, from: data)
    XCTAssertEqual(feed.days.flatMap(\.items).count, 385)
    let options = XCTMeasureOptions()
    options.iterationCount = 10
    measure(metrics: [XCTClockMetric()], options: options) {
      _ = try? APIClient.decode(Feed.self, from: data)
    }
  }
}
