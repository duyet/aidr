import AIDRKit
import Foundation
import Testing

struct RankBoardTests {
  func store() throws -> UserDefaults {
    try #require(UserDefaults(suiteName: "rank-board-\(UUID().uuidString)"))
  }

  @Test func aStoryThatJustAppearedIsNew() {
    let marks = RankBoard.diff(from: ["a", "b", "c"], to: ["a", "x", "b", "c"])
    #expect(marks == ["x": .fresh])
  }

  /// A fresh edition read against a short or unrelated earlier look made every
  /// row say New. New is for a few additions, never for most of the list.
  @Test func aListThatIsMostlyNewCarriesNoNewMarks() {
    let before = ["a", "b", "c"]
    let after = (0..<12).map { "s\($0)" } + ["a"]
    #expect(RankBoard.diff(from: before, to: after).values.allSatisfy { $0 != .fresh })
    let unrelated = (0..<10).map { "n\($0)" }
    #expect(RankBoard.diff(from: before, to: unrelated).isEmpty)
  }

  @Test func aThirdNewIsStillNew() {
    let before = (0..<9).map { "s\($0)" }
    let after = ["n1", "n2", "n3"] + before
    #expect(RankBoard.diff(from: before, to: after).count == 3)
    let more = ["n1", "n2", "n3", "n4", "n5"] + before
    #expect(RankBoard.diff(from: before, to: more).isEmpty)
  }

  @Test func aFreshEditionAfterAShortFirstLookStaysQuietAndLearnsTheList() throws {
    let defaults = try store()
    _ = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["a", "b", "c"], store: defaults)
    let ids = (0..<20).map { "s\($0)" }
    #expect(RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ids, store: defaults).isEmpty)
    let next = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["n"] + ids, store: defaults)
    #expect(next == ["n": .fresh], "the quiet look was remembered as the baseline")
  }

  @Test func aClimbOfThreePlacesSaysHowFar() {
    let marks = RankBoard.diff(from: ["a", "b", "c", "d", "e"], to: ["a", "e", "b", "c", "d"])
    #expect(marks["e"] == .up(3))
    #expect(marks["b"] == nil, "pushed down a place is not news")
  }

  @Test func aSmallShuffleBelowTheTopFiveStaysQuiet() {
    let before = (0..<10).map { "s\($0)" }
    var after = before
    after.swapAt(7, 8)
    #expect(RankBoard.diff(from: before, to: after).isEmpty)
  }

  @Test func enteringTheTopFiveIsMarkedEvenByOnePlace() {
    let before = (0..<8).map { "s\($0)" }
    var after = before
    after.swapAt(4, 5)
    #expect(RankBoard.diff(from: before, to: after) == ["s5": .up(1)])
  }

  @Test func theFirstLookAtADayIsQuiet() throws {
    let defaults = try store()
    #expect(RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["a", "b"], store: defaults).isEmpty)
  }

  @Test func marksStayUntilTheOrderChangesAgain() throws {
    let defaults = try store()
    _ = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["a", "b"], store: defaults)
    let moved = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["n", "a", "b"], store: defaults)
    #expect(moved == ["n": .fresh])
    let again = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["n", "a", "b"], store: defaults)
    #expect(again == moved, "a relaunch on the same order keeps the marks")
  }

  @Test func aNewDayStartsQuiet() throws {
    let defaults = try store()
    _ = RankBoard.marks(list: "ranked-en", date: "2026-11-30", ids: ["a", "b"], store: defaults)
    #expect(RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["c", "d"], store: defaults).isEmpty)
  }

  @Test func eachListKeepsItsOwnOrder() throws {
    let defaults = try store()
    _ = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["a", "b"], store: defaults)
    _ = RankBoard.marks(list: "digest-en", date: "2026-12-01", ids: ["x", "y"], store: defaults)
    let ranked = RankBoard.marks(list: "ranked-en", date: "2026-12-01", ids: ["a", "b"], store: defaults)
    #expect(ranked.isEmpty, "the digest did not overwrite the ranked list")
  }
}
