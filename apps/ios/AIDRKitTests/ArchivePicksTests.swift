import AIDRKit
import Foundation
import Testing

struct ArchivePicksTests {
  // MARK: Week strip

  @Test func stripRunsFromTheFirstEditionWeekToThisWeek() {
    let weeks = ArchiveWeekStrip.weeks(today: "2026-12-03")
    // 2026-08-15 (the first edition) is a Saturday of W33; 2026-12-03 is in W49.
    #expect(weeks.first == "2026-W33")
    #expect(weeks.last == "2026-W49")
    #expect(weeks.count == 17)
    #expect(weeks == weeks.sorted())
    #expect(Set(weeks).count == weeks.count)
  }

  @Test func stripNeverPagesIntoTheFuture() {
    #expect(ArchiveWeekStrip.clamp("2027-W05", today: "2026-12-03") == "2026-W49")
    #expect(ArchiveWeekStrip.clamp("2026-W10", today: "2026-12-03") == "2026-W33")
    #expect(ArchiveWeekStrip.clamp("2026-W45", today: "2026-12-03") == "2026-W45")
  }

  @Test func stripCrossesTheYearOnIsoWeeks() {
    // 2027-01-01 is a Friday of 2026-W53; the next Monday starts 2027-W01.
    let weeks = ArchiveWeekStrip.weeks(today: "2027-01-05")
    #expect(weeks.suffix(2) == ["2026-W53", "2027-W01"])
  }

  @Test func pagingKeepsTheWeekdayInsideTheArchive() {
    // Thursday stays Thursday a week back.
    #expect(ArchiveWeekStrip.selection(in: "2026-W48", keeping: "2026-12-03", today: "2026-12-03") == "2026-11-26")
    // A Monday in the first week moves up to the first edition day.
    #expect(ArchiveWeekStrip.selection(in: "2026-W33", keeping: "2026-11-23", today: "2026-12-03") == "2026-08-15")
    // A Sunday in this week moves back to today, never a future day.
    #expect(ArchiveWeekStrip.selection(in: "2026-W49", keeping: "2026-11-29", today: "2026-12-03") == "2026-12-03")
    // Nothing selected yet: the week's newest archive day.
    #expect(ArchiveWeekStrip.selection(in: "2026-W48", keeping: nil, today: "2026-12-03") == "2026-11-29")
    #expect(ArchiveWeekStrip.selection(in: "2026-W49", keeping: nil, today: "2026-12-03") == "2026-12-03")
    // A week after today has no day to select.
    #expect(ArchiveWeekStrip.selection(in: "2026-W50", keeping: nil, today: "2026-12-03") == nil)
  }

  @Test func stripLabelReadsInEachLanguage() {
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

  @Test func collageTakesTopPicturesOncePerPictureAndLanguage() throws {
    let edition = try APIClient.decode(ArchiveWeekEdition.self, from: Data(Self.edition.utf8))
    #expect(ArchiveCollage.pick(edition, lang: .en).map(\.itemId) == ["a1", "d4", "e5"])
    // Vietnamese never shows the untranslated story's picture.
    #expect(ArchiveCollage.pick(edition, lang: .vi).map(\.itemId) == ["a1", "d4"])
    #expect(ArchiveCollage.pick(edition, lang: .en, limit: 1).map(\.itemId) == ["a1"])
  }
}
