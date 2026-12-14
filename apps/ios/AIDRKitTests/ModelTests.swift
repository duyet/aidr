import AIDRKit
import Foundation
import Testing

struct ModelTests {
  @Test func feedDecodes() throws {
    let feed = try Fixtures.feed()
    let tldr = try #require(feed.tldr)
    #expect(tldr.date == "2026-11-28")
    #expect(tldr.bulletsEn.count == 16)
    #expect(tldr.bulletsVi.count == 16)
    #expect(feed.days.count == 4)
    #expect(!feed.categories.isEmpty)
    #expect(!feed.learnedKeywords.isEmpty)
    let calendar = Calendar(identifier: .gregorian)
    let updated = try #require(feed.updatedDate)
    #expect(calendar.component(.year, from: updated) == 2026)
    let item = try #require(feed.days.first?.items.first)
    #expect(calendar.component(.year, from: try #require(item.publishedDate)) == 2026)
  }

  @Test func publicStoryAndWeekDecode() throws {
    let edition = try APIClient.decode(PublicEdition.self, from: Fixtures.data("public"))
    #expect(!edition.stories.isEmpty)
    let story = try APIClient.decode(Item.self, from: Fixtures.data("story"))
    #expect(story.permalink != nil)
    #expect(!story.sources.isEmpty)
    let week = try APIClient.decode(ArchiveWeekEdition.self, from: Fixtures.data("week"))
    #expect(week.week == "2026-W48")
    #expect(!week.stories.isEmpty)
  }

  @Test func titlesNeverFallBackAcrossLanguages() throws {
    let json = #"{"id":"x","url":"https://a.b","title":"Only English","title_vi":null}"#
    let item = try APIClient.decode(Item.self, from: Data(json.utf8))
    #expect(item.title(in: .en) == "Only English")
    #expect(item.title(in: .vi) == nil)
  }

  @Test func aBadTldrOrCountIsNilNotAFailure() throws {
    let json = #"{"tldr":{"date":5,"bullets_en":{}},"days":[{"date":"2026-11-28","items":[{"id":"a"}]}],"totalStories":"x","updatedAt":"y"}"#
    let feed = try APIClient.decode(Feed.self, from: Data(json.utf8))
    #expect(feed.tldr == nil)
    #expect(feed.totalStories == nil)
    #expect(feed.updatedAt == nil)
    #expect(feed.days[0].items.map(\.id) == ["a"])
  }

  @Test func aNullSourceUrlKeepsTheFeed() throws {
    let json = #"""
    {"tldr":{"date":"2026-11-28","bulletsEn":[{"text":"One","itemIds":["a"]},{"itemIds":["b"]},"junk"],"bulletsVi":null},
     "days":[{"date":"2026-11-28","items":[
       {"id":"a","url":"https://a.b","title":"Kept","tags":["x",7,"y"],
        "sources":[{"kind":"source","url":null},{"kind":"hn","url":"https://n.ycombinator.com/item?id=1"},{"author":"no kind"},"junk"]},
       {"title":"no id, dropped"},
       {"id":"c","title":"Also kept"}]},
      {"items":[]}],
     "categories":[{"name":"AI","count":3},{"name":"bad"}],"trending":null}
    """#
    let feed = try APIClient.decode(Feed.self, from: Data(json.utf8))
    #expect(feed.tldr?.bulletsEn.map(\.text) == ["One"])
    #expect(feed.tldr?.bulletsVi == [])
    #expect(feed.days.count == 1)
    #expect(feed.days[0].items.map(\.id) == ["a", "c"])
    let item = feed.days[0].items[0]
    #expect(item.tags == ["x", "y"])
    #expect(item.sources.count == 2)
    #expect(item.sources[0].url == nil)
    #expect(item.sources[1].url == "https://n.ycombinator.com/item?id=1")
    #expect(feed.categories.map(\.name) == ["AI"])
    #expect(feed.trending.isEmpty)
  }

  @Test func languageFollowsTheSystem() {
    #expect(Lang.preferred(["vi-VN", "en"]) == .vi)
    #expect(Lang.preferred(["vi"]) == .vi)
    #expect(Lang.preferred(["en-US", "vi"]) == .en)
    #expect(Lang.preferred(["fr"]) == .en)
    #expect(Lang.preferred([]) == .en)
  }
}
