import AIDRKit
import XCTest

/// The feed as aidr.today served it on 2026-12-03 (831 KB, 385 stories), the
/// size every launch decodes. The median goes to the perf history as
/// `perf.feeddecode.clock_time_monotonic` and has a budget in
/// scripts/perf-budgets.json (apps/ios/perf/README.md).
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
