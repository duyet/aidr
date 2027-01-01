@testable import AIDRKit
import CoreGraphics
import Testing

struct FeedLayoutTests {
  @Test func automaticIsAGridOnlyOnARegularIPad() {
    #expect(FeedLayout.showsGrid(style: .automatic, regularWidth: true, pad: true))
    #expect(!FeedLayout.showsGrid(style: .automatic, regularWidth: false, pad: true))
    #expect(!FeedLayout.showsGrid(style: .automatic, regularWidth: true, pad: false))
    #expect(!FeedLayout.showsGrid(style: .list, regularWidth: true, pad: true))
    #expect(FeedLayout.showsGrid(style: .grid, regularWidth: false, pad: false))
  }

  @Test func columnsFollowThePaneNotTheDeviceName() {
    #expect(FeedLayout.columns(width: 390, height: 844, phone: true, accessibility: false) == 1)
    #expect(FeedLayout.columns(width: 900, height: 400, phone: true, accessibility: false) == 1)
    #expect(FeedLayout.columns(width: 400, height: 800, phone: false, accessibility: false) == 1)
    #expect(FeedLayout.columns(width: 1024, height: 1366, phone: false, accessibility: false) == 2)
    #expect(FeedLayout.columns(width: 1366, height: 1024, phone: false, accessibility: false) == 3)
    #expect(FeedLayout.columns(width: 780, height: 700, phone: false, accessibility: false) == 3)
    #expect(FeedLayout.columns(width: 779, height: 700, phone: false, accessibility: false) == 2)
    #expect(FeedLayout.columns(width: 1024, height: 1366, phone: false, accessibility: true) == 1)
    #expect(FeedLayout.columns(width: 1366, height: 1024, phone: false, accessibility: true) == 2)
    #expect(FeedLayout.columns(width: 390, height: 844, phone: true, accessibility: true) == 1)
  }

  @Test func archiveCardsGoThreeAcrossOnlyOnAWideIPad() {
    #expect(FeedLayout.archiveColumns(width: 1032, phone: false, accessibility: false) == 3)
    #expect(FeedLayout.archiveColumns(width: 834, phone: false, accessibility: false) == 2)
    #expect(FeedLayout.archiveColumns(width: 956, phone: true, accessibility: false) == 2)
    #expect(FeedLayout.archiveColumns(width: 1032, phone: false, accessibility: true) == 2)
  }

  @Test func theMinimumFitsTheChosenColumnsAndNotOneMore() {
    let width: CGFloat = 1000
    let spacing: CGFloat = 12
    let minimum = FeedLayout.columnMinimum(gridWidth: width, columns: 3, spacing: spacing) - 1
    #expect(3 * minimum + 2 * spacing <= width)
    #expect(4 * minimum + 3 * spacing > width)
    #expect(FeedLayout.columnMinimum(gridWidth: 0, columns: 3, spacing: spacing) == 10_000)
  }
}
