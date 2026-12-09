import AIDRKit
import CoreGraphics
import Testing

/// The chip rows must break the same way when measured and when placed, or the
/// line under them overlaps the last row.
struct FlowRowsTests {
  @Test func itemsThatFitShareOneRow() {
    #expect(FlowRows.rows(for: [40, 40, 40], maxWidth: 130, spacing: 5) == [0..<3])
  }

  @Test func spacingCountsBetweenItemsNotAfterTheLast() {
    // 40 + 5 + 40 + 5 + 40 = 130 fits exactly; one point less wraps.
    #expect(FlowRows.rows(for: [40, 40, 40], maxWidth: 130, spacing: 5).count == 1)
    #expect(FlowRows.rows(for: [40, 40, 40], maxWidth: 129, spacing: 5) == [0..<2, 2..<3])
  }

  @Test func anItemWiderThanTheRowStillGetsItsOwnRow() {
    #expect(FlowRows.rows(for: [200, 20], maxWidth: 100, spacing: 5) == [0..<1, 1..<2])
  }

  @Test func anUnboundedWidthIsOneRow() {
    #expect(FlowRows.rows(for: [40, 40, 40], maxWidth: .infinity, spacing: 5) == [0..<3])
  }

  @Test func noItemsMakeNoRows() {
    #expect(FlowRows.rows(for: [], maxWidth: 100, spacing: 5).isEmpty)
  }
}
