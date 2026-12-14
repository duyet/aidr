import AIDRKit
import CoreGraphics
import Testing

struct FlowRowsTests {
  @Test func itemsThatFitShareOneRow() {
    #expect(FlowRows.rows(for: [40, 40, 40], maxWidth: 130, spacing: 5) == [0..<3])
  }

  @Test func spacingCountsBetweenItemsNotAfterTheLast() {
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

  @Test func theUsedWidthIsTheWidestRowWithSpacingBetweenItems() {
    #expect(FlowRows.usedWidth(for: [40, 40, 40], maxWidth: 130, spacing: 5) == 130)
    #expect(FlowRows.usedWidth(for: [40, 40, 40], maxWidth: 129, spacing: 5) == 85)
    #expect(FlowRows.usedWidth(for: [], maxWidth: 100, spacing: 5) == 0)
  }

  /// A lab chip such as "Mohamed bin Zayed University of Artificial Intelligence" is wider than a phone. The layout
  /// used to report its width, and the sheet around it was laid out that wide.
  @Test func anItemWiderThanTheRowNeverWidensTheLayout() {
    #expect(FlowRows.usedWidth(for: [60, 530, 60], maxWidth: 360, spacing: 8) == 360)
    #expect(FlowRows.usedWidth(for: [530], maxWidth: 360, spacing: 8) == 360)
    for maxWidth in stride(from: CGFloat(0), through: 600, by: 37) {
      #expect(FlowRows.usedWidth(for: [90, 530, 70, 640, 120, 50], maxWidth: maxWidth, spacing: 8) <= maxWidth)
    }
  }

  @Test func noProposedWidthKeepsEveryItemOnOneRow() {
    #expect(FlowRows.usedWidth(for: [40, 530, 40], maxWidth: .infinity, spacing: 5) == 620)
  }
}
