import AIDRKit
import Foundation
import Testing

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
    #expect(release.logoURL?.absoluteString == "https://aidr.today/media/providers/google-v1.png")
  }

  /// The owner's note on build 524: the timeline shows the real logo. A release with no usable logo
  /// (an older server, a null, an empty or non-https string, a bad URL) has none, so its row keeps the monogram.
  @Test func aReleaseHasALogoOnlyWhenTheServerSendsAnHttpsURL() throws {
    func logo(_ field: String) throws -> URL? {
      try Self.page(#"{"releases":[{"id":"r","family":"F","org":"o"\#(field),"date":"2026-12-10","kind":"api","models":[\#(Self.model("a"))],"stories":[]}]}"#)
        .releases.first?.logoURL
    }
    #expect(try logo(#","logo":"https://cdn-avatars.huggingface.co/v1/a/b.png""#)?.host() == "cdn-avatars.huggingface.co")
    #expect(try logo("") == nil, "a response from before the field")
    #expect(try logo(#","logo":null"#) == nil)
    #expect(try logo(#","logo":"""#) == nil)
    #expect(try logo(#","logo":"http://aidr.today/a.png""#) == nil)
    #expect(try logo(#","logo":"/media/providers/openai-v1.png""#) == nil)
    #expect(try logo(#","logo":42"#) == nil, "a wrong type loses the logo, not the release")
    let page = try Self.page(#"{"releases":[{"id":"r","family":"F","org":"o","logo":"https://aidr.today/media/providers/qwen-v1.png","date":"2026-12-10","kind":"api","models":[\#(Self.model("a")),\#(Self.model("b"))],"stories":[]}]}"#)
    #expect(page.models(except: "a").first?.logoURL?.lastPathComponent == "qwen-v1.png", "Compare lists a model with its organization's logo")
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

  @Test func aStoryTitleShowsOnlyInItsOwnLanguage() throws {
    let stories = #"[{"id":"f1a00001c0ffee01","title":"Fern-3 ships","title_lang":"en","path":"/f1a00001?lang=vi","published_at":1}]"#
    let page = try Self.page(#"{"releases":[\#(Self.release("a", date: "2026-12-11", stories: stories))]}"#)
    let story = try #require(page.releases.first?.story)
    #expect(story.title(in: .en) == "Fern-3 ships")
    #expect(story.title(in: .vi) == nil)
    #expect(page.releases.first?.storyIDs == ["f1a00001c0ffee01"], "the tap still opens the story, which has its own Vietnamese page")
  }

  static func model(_ key: String, extra: String = "") -> String {
    #"{"key":"\#(key)","name":"\#(key)"\#(extra)}"#
  }

  static func models(_ json: String) throws -> [ReleasedModel] {
    try page(#"{"releases":[{"id":"r","family":"F","org":"o","date":"2026-12-10","kind":"api","models":[\#(json)],"stories":[]}]}"#)
      .releases.first?.models ?? []
  }

  /// The owner's note on build 502: a release shows its benchmarks. Only what the card states: a result
  /// with no number is dropped, and a response from before the field has none.
  @Test func aModelCarriesOnlyTheBenchmarksItsCardStates() throws {
    let stated = #","benchmarks":[{"dataset":"ReasonBench","metric":"Accuracy","value":71.2},{"dataset":"MathSet","metric":"Accuracy"},{"dataset":"Tiny","metric":"F1","value":0.8534}]"#
    let models = try Self.models("\(Self.model("a", extra: stated)),\(Self.model("b"))")
    #expect(models.first?.benchmarks.map(\.label) == ["ReasonBench · Accuracy", "Tiny · F1"])
    #expect(models.first?.benchmarks.map { ModelSpecFormat.score($0.value) } == ["71.2", "0.853"])
    #expect(models.last?.benchmarks == [])
  }

  /// Compare never fills a gap: a spec or a result one side did not state is nil, which the screen
  /// writes as "Not published". Every spec row is there for both, and a benchmark either card states gets a row.
  @Test func aComparisonLeavesWhatASideDidNotStateEmpty() throws {
    let left = #","params":7996156490,"license":"open-weights-1.0","weights_url":"https://labwire.news/w","benchmarks":[{"dataset":"ReasonBench","metric":"Accuracy","value":71.2},{"dataset":"MathSet","metric":"Accuracy","value":64.5}]"#
    let right = #","context_tokens":131072,"price_in_per_m":0.15,"price_out_per_m":0.6,"api_url":"https://labwire.news/a","benchmarks":[{"dataset":"reasonbench","metric":"accuracy","value":58.9},{"dataset":"CodeSet","metric":"Pass","value":40}]"#
    let models = try Self.models("\(Self.model("a", extra: left)),\(Self.model("b", extra: right))")
    let both = ModelComparison(models[0], models[1], lang: .en)
    #expect(both.specs.map(\.label) == ["Weights", "Parameters", "Context", "Input / 1M tokens", "Output / 1M tokens", "License"])
    #expect(both.specs.map(\.left) == ["Open weights", "8B", nil, nil, nil, "open-weights-1.0"])
    #expect(both.specs.map(\.right) == ["API", nil, "128K", "$0.15", "$0.6", nil])
    #expect(both.benchmarks.map(\.label) == ["ReasonBench · Accuracy", "MathSet · Accuracy", "CodeSet · Pass"])
    #expect(both.benchmarks.map(\.left) == ["71.2", "64.5", nil])
    #expect(both.benchmarks.map(\.right) == ["58.9", nil, "40"])
    #expect(ModelComparison(models[0], models[1], lang: .vi).specs.first?.label == "Trọng số")
    #expect(ModelSpecFormat.notPublished(.en) == "Not published" && ModelSpecFormat.notPublished(.vi) == "Chưa công bố")
    let bare = try Self.models("\(Self.model("c")),\(Self.model("d"))")
    #expect(ModelComparison(bare[0], bare[1], lang: .en).benchmarks.isEmpty, "no card, no benchmark rows")
  }

  /// What Compare offers: every other model of the window with its organization, a sibling size included.
  @Test func aModelComparesWithEveryOtherModelOfTheWindow() throws {
    let json = #"{"releases":[\#(Self.release("a", date: "2026-12-11")),\#(Self.release("b", date: "2026-12-11", kind: "api")),\#(Self.release("c", date: "2026-12-09"))]}"#
    let page = try Self.page(json)
    #expect(page.models(except: "k-a").map(\.id) == ["k-b", "k-c"])
    #expect(page.models(except: "k-a").first?.org == "fernlab")
    #expect(page.release(id: "c")?.date == "2026-12-09")
    #expect(page.release(id: "gone") == nil)
  }

  /// The timeline row: an organization's mark is its own two letters on a colour that never changes
  /// for that name, and a family of several sizes says how many.
  @Test func anOrganizationsMarkIsStableAndARowCountsItsModels() throws {
    #expect(ProviderMonogram(org: "OpenAI").letters == "Op")
    #expect(ProviderMonogram(org: "z-ai").letters == "Za")
    #expect(ProviderMonogram(org: "…").letters == "?")
    #expect(ProviderMonogram(org: "fernlab") == ProviderMonogram(org: "FernLab"))
    #expect((0..<ProviderMonogram.toneCount).contains(ProviderMonogram(org: "quillworks").tone))
    #expect(Set(["openai", "google", "qwen", "mistralai", "deepseek-ai", "meta-llama"].map { ProviderMonogram(org: $0).tone }).count > 1)
    let one = try #require(try Self.page(#"{"releases":[\#(Self.release("a", date: "2026-12-11"))]}"#).releases.first)
    #expect(one.byline(.en) == "fernlab")
    let two = try #require(try Self.page(#"{"releases":[{"id":"r","family":"F","org":"o","date":"2026-12-10","kind":"api","models":[\#(Self.model("a")),\#(Self.model("b"))],"stories":[]}]}"#).releases.first)
    #expect(two.byline(.en) == "o · 2 models")
    #expect(two.byline(.vi) == "o · 2 model")
  }

  @Test func anUnknownKindLosesOnlyThatRelease() throws {
    let json = #"{"releases":[\#(Self.release("a", date: "2026-12-11", kind: "hosted")),\#(Self.release("b", date: "2026-12-11"))]}"#
    #expect(try Self.page(json).releases.map(\.id) == ["b"])
  }
}
