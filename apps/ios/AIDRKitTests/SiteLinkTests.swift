import AIDRKit
import Foundation
import Testing

struct SiteLinkTests {
  @Test func aStoryPrefixOpensThatStory() throws {
    #expect(try parsed("https://aidr.today/a1b2c3d4") == .story(id: "a1b2c3d4"))
    #expect(try parsed("https://aidr.today/a1b2c3d4abcd") == .story(id: "a1b2c3d4"))
  }

  @Test func aTitledStorySlugUsesTheHexPrefix() throws {
    #expect(try parsed("https://aidr.today/some-title-a1b2c3d4") == .story(id: "a1b2c3d4"))
    #expect(try parsed("https://aidr.today/some-title-a1b2c3d4abcd") == .story(id: "a1b2c3d4"))
  }

  @Test func aDayPathOpensThatDay() throws {
    #expect(try parsed("https://aidr.today/date/2026-12-03") == .day(date: "2026-12-03"))
    #expect(try parsed("https://aidr.today/date/2026-12-03/") == .day(date: "2026-12-03"))
    #expect(try parsed("https://aidr.today/date/nope") == nil)
  }

  @Test func aWeekPathOpensThatWeek() throws {
    #expect(try parsed("https://aidr.today/week/2026-W41") == .week(id: "2026-W41"))
    #expect(try parsed("https://aidr.today/week/2026-w41") == .week(id: "2026-W41"))
    #expect(try parsed("https://aidr.today/week/something.md") == nil)
  }

  @Test func papersOpensThePapersScreen() throws {
    #expect(try parsed("https://aidr.today/papers") == .papers(date: nil))
    #expect(try parsed("https://aidr.today/papers/") == .papers(date: nil))
  }

  @Test func aDatedPapersPathKeepsTheDate() throws {
    #expect(try parsed("https://aidr.today/papers/2026-12-03") == .papers(date: "2026-12-03"))
  }

  @Test func aPaperDetailLandsOnPapers() throws {
    #expect(try parsed("https://aidr.today/papers/p/abc") == .papers(date: nil))
    #expect(try parsed("https://aidr.today/papers/other") == nil)
  }

  @Test func modelsOpensTheModelsScreen() throws {
    #expect(try parsed("https://aidr.today/models") == .models)
    #expect(try parsed("https://aidr.today/models/huggingface/org/name") == .models)
    #expect(try parsed("https://aidr.today/models#releases") == .models)
  }

  @Test func theRootIsHome() throws {
    #expect(try parsed("https://aidr.today") == .home)
    #expect(try parsed("https://aidr.today/") == .home)
  }

  @Test func wwwIsTheSameHost() throws {
    #expect(try parsed("https://www.aidr.today/models") == .models)
    #expect(try parsed("https://WWW.AIDR.TODAY/papers") == .papers(date: nil))
  }

  @Test func httpIsRejected() throws {
    #expect(try parsed("http://aidr.today/a1b2c3d4") == nil)
  }

  @Test func aForeignHostIsRejected() throws {
    #expect(try parsed("https://example.com/a1b2c3d4") == nil)
    #expect(try parsed("https://www.example.com/a1b2c3d4") == nil)
  }

  @Test func aboutIsNotAScreen() throws {
    #expect(try parsed("https://aidr.today/about") == nil)
  }

  @Test func anApiPathIsNotAStory() throws {
    #expect(try parsed("https://aidr.today/api/story") == nil)
  }

  @Test func aLanguageQueryDoesNotChangeTheTarget() throws {
    #expect(try parsed("https://aidr.today/a1b2c3d4?lang=vi&utm_source=telegram") == .story(id: "a1b2c3d4"))
    #expect(try parsed("https://aidr.today/?lang=en") == .home)
  }

  @Test func theWidgetOpensTheChosenTimeline() throws {
    for timeline in TodayTimeline.allCases {
      let url = try #require(WidgetLink.url(timeline))
      #expect(SiteLink(url) == .timeline(timeline))
    }
    #expect(try parsed("aidr://today?timeline=NEWS") == .timeline(.news))
    #expect(try parsed("aidr://today") == nil)
    #expect(try parsed("aidr://today?timeline=other") == nil)
    #expect(try parsed("aidr://elsewhere?timeline=news") == nil)
    #expect(try parsed("https://aidr.today/?timeline=news") == .home)
  }

  /// A tap on a widget row opens that story. A row that is not a story opens the list it came from.
  @Test func aWidgetRowOpensItsOwnStory() throws {
    func opened(_ timeline: TodayTimeline, _ headline: WidgetHeadline?) throws -> SiteLink? {
      SiteLink(try #require(WidgetLink.url(timeline, headline: headline)))
    }
    #expect(try opened(.news, WidgetHeadline(id: "aaaa1111bbbb", title: "A")) == .story(id: "aaaa1111bbbb"))
    #expect(try opened(.news, WidgetHeadline(id: "digest-3", title: "A")) == .timeline(.news))
    #expect(try opened(.news, nil) == .timeline(.news))
    #expect(try opened(.papers, WidgetHeadline(id: "p", title: "P", date: "2026-12-23")) == .papers(date: "2026-12-23"))
    #expect(try opened(.papers, WidgetHeadline(id: "p", title: "P")) == .timeline(.papers))
    #expect(try opened(.models, WidgetHeadline(id: "m", title: "M", date: "2026-12-23")) == .timeline(.models))
    #expect(try parsed("aidr://story?id=../x") == nil)
    #expect(try parsed("aidr://paper?date=soon") == nil)
  }

  private func parsed(_ raw: String) throws -> SiteLink? {
    SiteLink(try #require(URL(string: raw)))
  }
}
