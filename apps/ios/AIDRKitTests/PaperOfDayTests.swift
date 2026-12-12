import AIDRKit
import Foundation
import Testing

/// Paper of the day as the app reads /api/papers (docs/decisions/paper-of-the-day.md):
/// the production response decodes, each language reads only its own
/// explainer, and one bad row never blanks the list.
struct PaperOfDayTests {
  static func page(_ json: String) throws -> PapersPage {
    try APIClient.decode(PapersPage.self, from: Data(json.utf8))
  }

  static let explainer = #"{"tldr":"T","problem":"P","idea":"I","steps":["S1","S2"],"result":"R","limits":"L"}"#

  static func paper(date: String, titleVi: String = "null", en: String = explainer, vi: String = "null") -> String {
    #"{"date":"\#(date)","item_id":"abc12345def","paper_id":"2612.00001","title":"Sparse routers","title_vi":\#(titleVi),"authors":["Ann Lee","Bo Chen","Cy Diaz","Di Wu"],"paper_url":"https://labwire.news/papers/1","signals":{"upvotes":1,"mentions":1,"importance":7,"points":0,"score":2},"explainer_en":\#(en),"explainer_vi":\#(vi)}"#
  }

  @Test func theProductionResponseDecodesWithBothExplainers() throws {
    let page = try APIClient.decode(PapersPage.self, from: Fixtures.data("papers"))
    let paper = try #require(page.papers.first)
    #expect(paper.date == "2026-12-11")
    #expect(paper.itemId.count == 64)
    #expect(paper.paperURL?.host() == "arxiv.org")
    #expect(!paper.authors.isEmpty)
    let en = try #require(paper.explainer(.en))
    let vi = try #require(paper.explainer(.vi))
    #expect((2...4).contains(en.steps.count) && (2...4).contains(vi.steps.count))
    #expect(en.problem != vi.problem, "each language has its own text")
    #expect(paper.title(.vi) == paper.titleVi, "a VI reader sees the translated title")
    #expect(paper.originalTitle(.vi) == paper.title, "with the paper's own title under it")
  }

  /// A null explainer is "not ready", and the other language never stands in.
  @Test func aMissingExplainerNeverFallsBackToTheOtherLanguage() throws {
    let page = try Self.page(#"{"papers":[\#(Self.paper(date: "2026-12-10"))]}"#)
    let paper = try #require(page.papers.first)
    #expect(paper.explainer(.en)?.tldr == "T")
    #expect(paper.explainer(.vi) == nil)
    #expect(paper.title(.vi) == "Sparse routers", "with no translation the heading is the paper's own name")
    #expect(paper.originalTitle(.vi) == nil, "and it is not printed twice")
  }

  @Test func aMalformedRowOrExplainerLosesOnlyItself() throws {
    let broken = #"{"tldr":"T","problem":"P"}"#
    let json = #"{"papers":[{"date":"2026-12-09"},\#(Self.paper(date: "2026-12-08", en: broken))]}"#
    let page = try Self.page(json)
    #expect(page.papers.map(\.date) == ["2026-12-08"], "the row with no title is dropped, the next one stays")
    #expect(page.papers.first?.explainer(.en) == nil, "a broken explainer reads as not written yet")
  }

  /// The Today card shows only the pick of the audience-zone day, which starts at 17:00 UTC.
  @Test func todayIsTheAudienceZoneDay() throws {
    let page = try Self.page(#"{"papers":[\#(Self.paper(date: "2026-12-11")),\#(Self.paper(date: "2026-12-09"))]}"#)
    let morningThere = Date(timeIntervalSince1970: 1_796_950_800)  // 2026-12-11 08:00 UTC+7 is 01:00 UTC
    #expect(page.today(morningThere)?.date == "2026-12-11")
    let dayAfter = morningThere.addingTimeInterval(86_400)
    #expect(page.today(dayAfter) == nil, "no pick yet: no card, never yesterday's as today's")
    #expect(page.earlier(than: "2026-12-11").map(\.date) == ["2026-12-09"])
  }

  @Test func authorsAreShortenedWithACount() throws {
    let paper = try #require(try Self.page(#"{"papers":[\#(Self.paper(date: "2026-12-10"))]}"#).papers.first)
    #expect(paper.authorLine(.en) == "Ann Lee, Bo Chen, Cy Diaz and 1 more")
    #expect(paper.authorLine(.vi) == "Ann Lee, Bo Chen, Cy Diaz và 1 người khác")
    #expect(paper.authorLine(.en, shown: 4) == "Ann Lee, Bo Chen, Cy Diaz, Di Wu")
  }

  @Test func onlyWebLinksOpen() throws {
    let paper = try #require(try Self.page(#"{"papers":[\#(Self.paper(date: "2026-12-10"))]}"#).papers.first)
    #expect(paper.paperURL?.absoluteString == "https://labwire.news/papers/1")
    #expect(paper.shareURL(.vi)?.absoluteString == "https://aidr.today/papers/2026-12-10?lang=vi")
    var unsafe = paper
    unsafe.paperUrl = "javascript:alert(1)"
    #expect(unsafe.paperURL == nil)
  }
}
