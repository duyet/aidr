import AIDRKit
import Foundation
import Testing

struct BriefReadFilterTests {
  private func stories(_ pages: [BriefPage]) -> [BriefStory] {
    pages.compactMap { page -> BriefStory? in
      if case .story(let story) = page { return story }
      return nil
    }
  }

  private func deck() throws -> BriefDeck { BriefDeck.build(feed: try Fixtures.feed(), lang: .en) }

  @Test func nothingReadChangesNothing() throws {
    let deck = try deck()
    let shown = BriefReadFilter.apply(deck: deck, past: [], read: [], showRead: false)
    #expect(shown.deck == deck)
    #expect(shown.read.isEmpty)
  }

  /// Read stories leave the deck; cover and end stay, and the cover counts
  /// and previews only the stories left.
  @Test func readStoriesLeaveTodayAndTheCoverCountsTheRest() throws {
    let deck = try deck()
    let all = stories(deck.pages)
    let readIds = try [all[0], all[2]].map { try #require($0.row.itemId) }
    // The store keeps 8-character keys; the deck carries full ids.
    let shown = BriefReadFilter.apply(
      deck: deck, past: [], read: Set(readIds.map(ReadState.key)), showRead: false)
    #expect(shown.deck.pages.map(\.id) == ["cover", "story-2"] + (4...8).map { "story-\($0)" } + ["end"])
    guard case .cover(let cover) = shown.deck.pages[0] else { Issue.record("no cover"); return }
    #expect(cover.storyCount == 6)
    #expect(cover.top.map(\.position) == [2, 4, 5, 6])
    #expect(shown.read == [cover.date: 2])
  }

  /// After read-hiding a page counts the stories left, as the cover does, not
  /// its rank in the full edition. Page ids keep the rank, so the reader's
  /// place and the scroll position survive the filter.
  @Test func pagesCountTheStoriesLeftLikeTheCover() throws {
    let deck = try deck()
    let all = stories(deck.pages)
    let readIds = try all.prefix(3).map { try #require($0.row.itemId) }
    let shown = BriefReadFilter.apply(
      deck: deck, past: [], read: Set(readIds.map(ReadState.key)), showRead: false)
    let left = stories(shown.deck.pages)
    guard case .cover(let cover) = shown.deck.pages[0] else { Issue.record("no cover"); return }
    #expect(left.map(\.pageId) == (4...8).map { "story-\($0)" }, "page ids stay")
    #expect(left.map { shown.number(of: $0).position } == Array(1...5))
    #expect(left.allSatisfy { shown.number(of: $0).total == cover.storyCount })
    #expect(shown.number(of: left[0]) == BriefStoryNumber(position: 1, total: 5), "not 04/08")
  }

  @Test func withNothingHiddenPagesShowTheirRank() throws {
    let deck = try deck()
    let first = try #require(stories(deck.pages).first?.row.itemId)
    for shown in [
      BriefReadFilter.apply(deck: deck, past: [], read: [], showRead: false),
      BriefReadFilter.apply(deck: deck, past: [], read: [ReadState.key(first)], showRead: true),
    ] {
      for story in stories(shown.deck.pages) {
        #expect(shown.number(of: story) == BriefStoryNumber(position: story.position, total: story.total))
      }
    }
  }

  @Test func showReadKeepsEveryPageAndStillCountsTheReadOnes() throws {
    let deck = try deck()
    let first = try #require(stories(deck.pages).first?.row.itemId)
    let shown = BriefReadFilter.apply(deck: deck, past: [], read: [ReadState.key(first)], showRead: true)
    #expect(shown.deck == deck)
    #expect(shown.read == ["2026-11-28": 1])
  }

  /// Every story of an older day read: the day keeps its opening page, with
  /// nothing to show, which draws "All caught up".
  @Test func aDayReadToTheEndKeepsOnlyItsOpeningPage() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27", video: true), lang: .en))
    let partly = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-26"), lang: .en))
    let shown = BriefReadFilter.apply(
      deck: try deck(), past: [section, partly], read: ["00000001", "00000002", "00000003"], showRead: false)
    let done = shown.past[0]
    #expect(done.pages.map(\.id) == ["day-2026-11-27", "video-2026-11-27"])
    guard case .day(let header) = done.pages[0] else { Issue.record("no opening page"); return }
    #expect(header.shown == 0)
    #expect(header.top.isEmpty)
    #expect(header.count == 54, "the day's own count of ranked stories stays")
    #expect(done.storyIds.isEmpty)
    // The other day used the same ids, so it is read to the end too.
    #expect(shown.read["2026-11-27"] == 3)
    #expect(shown.read["2026-11-26"] == 3)
  }

  @Test func aPartlyReadDayPreviewsOnlyWhatIsLeft() throws {
    let section = try #require(BriefDayBuilder.section(BriefDayFixture.day("2026-11-27"), lang: .vi))
    let shown = BriefReadFilter.apply(deck: try deck(), past: [section], read: ["00000002"], showRead: false)
    #expect(shown.past[0].pages.map(\.id) == ["day-2026-11-27", "story-2026-11-27-1", "story-2026-11-27-3"])
    guard case .day(let header) = shown.past[0].pages[0] else { Issue.record("no opening page"); return }
    #expect(header.shown == 2)
    #expect(header.top.map(\.position) == [1, 3])
    #expect(shown.past[0].storyIds == ["00000001", "00000003"])
    // The progress bar counts the pages left in the day.
    let flow = BriefFlow(deck: shown.deck, past: shown.past, tail: nil)
    #expect(flow.progress(of: "story-2026-11-27-3")?.total == 3)
    // The pages left count 1 and 2 of 2.
    let left = stories(shown.past[0].pages)
    #expect(left.map { shown.number(of: $0) } == [
      BriefStoryNumber(position: 1, total: 2), BriefStoryNumber(position: 2, total: 2),
    ])
  }
}
