import AIDRKit
import Foundation
import Testing

/// Model releases as the app reads /api/models (apps/web/ALGORITHM.md §8b):
/// the production response decodes, specs read as the web writes them, the
/// list groups by day in the server's order, and a Vietnamese screen never
/// shows an English headline.
struct ModelReleasesTests {
  static func page(_ json: String) throws -> ModelReleasesPage {
    try APIClient.decode(ModelReleasesPage.self, from: Data(json.utf8))
  }

  static func release(_ id: String, date: String, kind: String = "open-weight", stories: String = "[]") -> String {
    #"{"id":"\#(id)","family":"Fern-3","org":"fernlab","date":"\#(date)","released_at":1796120985,"kind":"\#(kind)","importance":5,"models":[{"key":"k-\#(id)","name":"Fern-3-8B","kind":"\#(kind)","released_at":1796120985,"license":"open-weights-1.0","params":7996156490,"context_tokens":131072,"price_in_per_m":0.15,"price_out_per_m":0.6,"task":null,"weights_url":"https://labwire.news/w","api_url":null}],"stories":\#(stories)}"#
  }

  @Test func theProductionResponseDecodes() throws {
    let page = try APIClient.decode(ModelReleasesPage.self, from: Fixtures.data("models"))
    let release = try #require(page.releases.first)
    #expect(page.days == 14)
    #expect(release.kind == .openWeight)
    let model = try #require(release.models.first)
    #expect(model.params == 7_996_156_490)
    #expect(model.weightsURL != nil && model.apiURL == nil)
    #expect(model.specs(.vi).first == "8B tham số")
    #expect(release.story?.title(in: .vi) != nil, "the saved response was asked in Vietnamese")
  }

  @Test func specsReadAsTheWebWritesThem() {
    #expect(ModelSpecFormat.params(56_823_261_843) == "57B")
    #expect(ModelSpecFormat.params(7_615_616_512) == "7.6B")
    #expect(ModelSpecFormat.params(494_032_768) == "494M")
    #expect(ModelSpecFormat.context(131_072) == "128K")
    #expect(ModelSpecFormat.context(200_000) == "200K")
    #expect(ModelSpecFormat.context(1_048_576) == "1M")
    #expect(ModelSpecFormat.usd(0.15) == "$0.15")
    #expect(ModelSpecFormat.usd(2.5) == "$2.5")
    #expect(ModelSpecFormat.usd(0) == "$0")
  }

  @Test func aModelListsOnlyTheSpecsItsListingStates() throws {
    let page = try Self.page(#"{"releases":[\#(Self.release("a", date: "2026-12-10"))]}"#)
    let model = try #require(page.releases.first?.models.first)
    #expect(model.specs(.en) == ["8B params", "128K context", "$0.15 in / $0.6 out per 1M tokens", "open-weights-1.0"])
    #expect(model.specs(.vi) == ["8B tham số", "128K ngữ cảnh", "$0.15 vào / $0.6 ra mỗi 1 triệu token", "open-weights-1.0"])
    let bare = try Self.page(#"{"releases":[{"id":"b","family":"F","org":"o","date":"2026-12-10","kind":"api","models":[{"key":"x","name":"X"}],"stories":[]}]}"#)
    #expect(bare.releases.first?.models.first?.specs(.en) == [], "a spec the listing does not give stays out")
  }

  @Test func releasesGroupByDayInTheServersOrder() throws {
    let json = #"{"releases":[\#(Self.release("a", date: "2026-12-11")),\#(Self.release("b", date: "2026-12-11", kind: "api")),\#(Self.release("c", date: "2026-12-09"))]}"#
    let days = try Self.page(json).byDay
    #expect(days.map(\.date) == ["2026-12-11", "2026-12-09"])
    #expect(days.first?.releases.map(\.id) == ["a", "b"])
    #expect(days.first?.releases.last?.kind.label(.vi) == "API")
    #expect(days.first?.releases.first?.kind.label(.vi) == "Trọng số mở")
  }

  /// A story with no Vietnamese title comes with its English one, marked by `title_lang`; the app does not show it.
  @Test func aStoryTitleShowsOnlyInItsOwnLanguage() throws {
    let stories = #"[{"id":"f1a00001c0ffee01","title":"Fern-3 ships","title_lang":"en","path":"/f1a00001?lang=vi","published_at":1}]"#
    let page = try Self.page(#"{"releases":[\#(Self.release("a", date: "2026-12-11", stories: stories))]}"#)
    let story = try #require(page.releases.first?.story)
    #expect(story.title(in: .en) == "Fern-3 ships")
    #expect(story.title(in: .vi) == nil)
    #expect(page.storyIDs == ["f1a00001c0ffee01"], "the tap still opens the story, which has its own Vietnamese page")
  }

  @Test func anUnknownKindLosesOnlyThatRelease() throws {
    let json = #"{"releases":[\#(Self.release("a", date: "2026-12-11", kind: "hosted")),\#(Self.release("b", date: "2026-12-11"))]}"#
    #expect(try Self.page(json).releases.map(\.id) == ["b"])
  }
}
