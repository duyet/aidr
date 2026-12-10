import AIDRKit
import Foundation
import Testing

struct ArchivePicksTests {
  // MARK: Week label

  @Test func weekLabelReadsInEachLanguage() {
    #expect(ArchiveWeekStrip.label("2026-W48", lang: .vi) == "Tuần 48 · 23–29/11")
    #expect(ArchiveWeekStrip.label("2026-W48", lang: .en) == "Week 48 · Nov 23–29")
    #expect(ArchiveWeekStrip.label("2026-W49", lang: .vi) == "Tuần 49 · 30/11–6/12")
    #expect(ArchiveWeekStrip.label("2026-W49", lang: .en) == "Week 49 · Nov 30 – Dec 6")
    #expect(ArchiveWeekStrip.label("nope", lang: .en) == nil)
  }

  // MARK: Day highlights

  static let day = ArchiveDay(
    date: "2026-12-02", lang: .en,
    digest: [
      ArchiveDigestBullet(rank: 1, text: "Bullet one", storyId: "aaaa1111"),
      ArchiveDigestBullet(rank: 2, text: "Bullet two, no link"),
      ArchiveDigestBullet(rank: 3, text: "Bullet three", storyId: "bbbb2222"),
      ArchiveDigestBullet(rank: 4, text: "Bullet one again", storyId: "aaaa1111"),
    ],
    stories: [
      ArchiveRankedStory(rank: 2, title: "Ranked two", storyId: "aaaa1111", category: "Models", host: "a.com"),
      ArchiveRankedStory(rank: 1, title: "Ranked one", storyId: "cccc3333", category: "Chips", host: "c.com"),
      ArchiveRankedStory(rank: 3, title: "Ranked three", storyId: "dddd4444"),
    ],
    listed: 3, moreCount: 0)

  @Test func highlightsLeadWithTheDigestThenFillFromTheTop() {
    let picks = ArchiveHighlights.pick(Self.day, limit: 5)
    #expect(picks.map(\.id) == ["aaaa1111", "digest-2", "bbbb2222", "cccc3333", "dddd4444"])
    #expect(picks.map(\.text).prefix(2) == ["Bullet one", "Bullet two, no link"])
    // A bullet borrows its topic and publisher from its ranked line.
    #expect(picks[0].category == "Models")
    #expect(picks[0].host == "a.com")
    #expect(picks[1].storyId == nil)
    #expect(picks[3].text == "Ranked one")
  }

  @Test func highlightsStopAtTheLimit() {
    #expect(ArchiveHighlights.pick(Self.day, limit: 2).map(\.id) == ["aaaa1111", "digest-2"])
  }

  @Test func aDayWithoutDigestShowsItsTopStories() {
    var day = Self.day
    day.digest = []
    #expect(ArchiveHighlights.pick(day).map(\.id) == ["cccc3333", "aaaa1111", "dddd4444"])
  }

  // MARK: Collage

  static let edition = #"""
    {"week":"2026-W48","issue":9,"start_date":"2026-11-23","end_date":"2026-11-29","stories":[
      {"rank":4,"item_id":"d4","title":"Four","title_vi":"Bốn","image_url":"https://img.example/b.jpg"},
      {"rank":1,"item_id":"a1","title":"One","title_vi":"Một","image_url":"https://img.example/a.jpg"},
      {"rank":2,"item_id":"b2","title":"Two","title_vi":"Hai","image_url":null},
      {"rank":3,"item_id":"c3","title":"Three","title_vi":"Ba","image_url":"https://img.example/a.jpg"},
      {"rank":5,"item_id":"e5","title":"Five","title_vi":null,"image_url":"https://img.example/c.jpg"},
      {"rank":6,"item_id":"f6","title":"Six","title_vi":"Sáu","image_url":" "}
    ]}
    """#

  private func week(_ json: String = ArchivePicksTests.edition) throws -> ArchiveWeekEdition {
    try APIClient.decode(ArchiveWeekEdition.self, from: Data(json.utf8))
  }

  @Test func collageSkipsTheFirstCardsPictureOncePerPictureAndLanguage() throws {
    let edition = try week()
    // c3 shares a1's picture, which the first card shows right below.
    #expect(ArchiveCollage.pick(edition, lang: .en).cover.map(\.itemId) == ["d4", "e5"])
    // Vietnamese never shows the untranslated story's picture.
    #expect(ArchiveCollage.pick(edition, lang: .vi).cover.map(\.itemId) == ["d4"])
    #expect(ArchiveCollage.pick(edition, lang: .en, limit: 1).cover.map(\.itemId) == ["d4"])
    // A repeated picture shows on the first of its cards only.
    #expect(ArchiveCollage.pick(edition, lang: .en).hiddenCards == ["c3"])
  }

  @Test func theOnlyPictureStaysOnTheCoverAndLeavesTheFirstCard() throws {
    let pictures = ArchiveCollage.pick(
      try week(
        #"""
        {"week":"2026-W48","issue":9,"start_date":"2026-11-23","end_date":"2026-11-29","stories":[
          {"rank":1,"item_id":"a1","title":"One","image_url":"https://img.example/a.jpg"},
          {"rank":2,"item_id":"b2","title":"Two","image_url":null}
        ]}
        """#), lang: .en)
    #expect(pictures.cover.map(\.itemId) == ["a1"])
    #expect(pictures.hiddenCards == ["a1"])
  }
}
