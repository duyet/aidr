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

  @Test func feedPagesUseCardsOnlyWhereAPageHasRoom() {
    func columns(
      _ style: FeedStyle, _ width: CGFloat, _ height: CGFloat, regular: Bool = true, pad: Bool = true, big: Bool = false
    ) -> Int? {
      FeedLayout.pageColumns(
        style: style, regularWidth: regular, pad: pad, pane: CGSize(width: width, height: height), accessibility: big)
    }
    #expect(columns(.automatic, 1032, 1300) == 2)
    #expect(columns(.automatic, 1090, 980) == 3)
    #expect(columns(.grid, 1032, 1300) == 2)
    #expect(columns(.list, 1032, 1300) == nil)
    #expect(columns(.automatic, 450, 980) == nil)
    #expect(columns(.grid, 678, 980, regular: false) == nil)
    #expect(columns(.grid, 900, 400, pad: false) == nil)
    #expect(columns(.automatic, 1032, 1300, big: true) == nil)
  }

  @Test func aFeedPageHoldsWholeRowsOfCards() throws {
    let portrait = try #require(
      FeedLayout.pageGrid(space: CGSize(width: 984, height: 940), columns: 2, stories: 8, text: 104, spacing: 12))
    #expect(portrait.count == 6)
    #expect(3 * (portrait.picture + 104) + 2 * 12 <= 940)
    let landscape = try #require(
      FeedLayout.pageGrid(space: CGSize(width: 1042, height: 600), columns: 3, stories: 8, text: 104, spacing: 12))
    #expect(landscape.count == 6)
    #expect(2 * (landscape.picture + 104) + 12 <= 600)
    // Few stories: no empty rows, and a picture never taller than 16:9.
    let few = try #require(
      FeedLayout.pageGrid(space: CGSize(width: 984, height: 940), columns: 2, stories: 1, text: 104, spacing: 12))
    #expect(few.count == 1)
    #expect(few.picture == few.cardWidth * 9 / 16)
    #expect(FeedLayout.pageGrid(space: CGSize(width: 984, height: 200), columns: 2, stories: 8, text: 104, spacing: 12) == nil)
  }

  @Test func theMinimumFitsTheChosenColumnsAndNotOneMore() {
    let width: CGFloat = 1000
    let spacing: CGFloat = 12
    let minimum = FeedLayout.columnMinimum(gridWidth: width, columns: 3, spacing: spacing) - 1
    #expect(3 * minimum + 2 * spacing <= width)
    #expect(4 * minimum + 3 * spacing > width)
    #expect(FeedLayout.columnMinimum(gridWidth: 0, columns: 3, spacing: spacing) == 10_000)
  }

  @Test func aListPageShowsSummariesBeforeMoreStories() {
    func lists(pad: Bool, summaries: Bool) -> [[Int]] {
      FeedLayout.pageLists(pad: pad, summaries: summaries).map { [$0.stories, $0.summaries] }
    }
    #expect(lists(pad: false, summaries: false) == [[4, 0], [3, 0], [2, 0], [1, 0]])
    #expect(lists(pad: false, summaries: true) == [[3, 3], [4, 1], [3, 1], [3, 0], [2, 0], [1, 0]])
    #expect(lists(pad: true, summaries: false) == [[8, 0], [6, 0], [4, 0], [3, 0], [2, 0], [1, 0]])
    #expect(
      lists(pad: true, summaries: true)
        == [[8, 8], [6, 6], [8, 0], [6, 0], [3, 3], [4, 1], [3, 1], [3, 0], [2, 0], [1, 0]])
  }

  @Test func aListPageTakesTheFirstListThatFitsAndNeverNothing() {
    let lists = FeedLayout.pageLists(pad: false, summaries: true)
    func chosen(_ height: CGFloat) -> FeedLayout.PageList? {
      FeedLayout.pageList(lists, height: height) { CGFloat($0.stories * 84 + $0.summaries * 50) }
    }
    #expect(chosen(402) == .init(stories: 3, summaries: 3), "exactly the height fits")
    #expect(chosen(401) == .init(stories: 4, summaries: 1))
    #expect(chosen(300) == .init(stories: 3, summaries: 0))
    #expect(chosen(0) == .init(stories: 1, summaries: 0), "one story shows even when it does not fit")
  }
}
