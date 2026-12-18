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
    #expect(days.first?.releases.last?.kind.label == "API")
    #expect(days.first?.releases.first?.kind.label == "Open Weight")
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

  /// Owner's note, build 544: "Hide information not available". The detail screen lists only the specs a
  /// listing states; Compare keeps every row, so a gap on one side stays visible there.
  @Test func theDetailListsOnlyThePublishedSpecs() throws {
    let stated = #","params":7996156490,"license":"open-weights-1.0","weights_url":"https://labwire.news/w""#
    let models = try Self.models("\(Self.model("a", extra: stated)),\(Self.model("b"))")
    #expect(models[0].publishedSpecRows(.en).map(\.id) == ["weights", "params", "license"])
    #expect(models[0].publishedSpecRows(.en).allSatisfy { $0.value != nil })
    #expect(models[1].publishedSpecRows(.vi).map(\.id) == ["weights"], "a bare model keeps its kind, which is always known")
    #expect(models[0].specRows(.en).count == 7, "Compare still has every row")
  }

  /// Owner's note, build 544: "Link to anyrouter.dev if existing". The server sends the page only for a
  /// model AnyRouter lists; anything that is not an https URL is no link.
  @Test func aModelLinksAnyRouterOnlyWhenTheServerSendsItsPage() throws {
    func url(_ extra: String) throws -> URL? { try Self.models(Self.model("a", extra: extra)).first?.anyrouterURL }
    #expect(try url(#","anyrouter_url":"https://anyrouter.dev/model/openai/gpt-6.3-astra""#)?.path == "/model/openai/gpt-6.3-astra")
    #expect(try url("") == nil, "a response from before the field")
    #expect(try url(#","anyrouter_url":null"#) == nil)
    #expect(try url(#","anyrouter_url":"""#) == nil)
    #expect(try url(#","anyrouter_url":42"#) == nil, "a wrong type loses the link, not the model")
  }

  /// Compare never fills a gap: a spec or a result one side did not state is nil, which the screen
  /// writes as "Not published". Every spec row is there for both, and a benchmark either card states gets a row.
  @Test func aComparisonLeavesWhatASideDidNotStateEmpty() throws {
    let left = #","params":7996156490,"license":"open-weights-1.0","weights_url":"https://labwire.news/w","benchmarks":[{"dataset":"ReasonBench","metric":"Accuracy","value":71.2},{"dataset":"MathSet","metric":"Accuracy","value":64.5}]"#
    let right = #","context_tokens":131072,"price_in_per_m":0.15,"price_out_per_m":0.6,"api_url":"https://labwire.news/a","benchmarks":[{"dataset":"reasonbench","metric":"accuracy","value":58.9},{"dataset":"CodeSet","metric":"Pass","value":40}]"#
    let models = try Self.models("\(Self.model("a", extra: left)),\(Self.model("b", extra: right))")
    let both = ModelComparison(models[0], models[1], lang: .en)
    #expect(
      both.specs.map(\.label)
        == ["Weights", "Parameters", "Context", "Input / 1M tokens", "Output / 1M tokens", "License", "Reasoning"])
    #expect(both.specs.map(\.left) == ["Open Weight", "8B", nil, nil, nil, "open-weights-1.0", nil])
    #expect(both.specs.map(\.right) == ["API", nil, "128K", "$0.15", "$0.6", nil, nil])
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

  static let credit = #"{"name":"Epoch AI","url":"https://epoch.ai/data/ai-models","license":"CC BY 4.0","license_url":"https://creativecommons.org/licenses/by/4.0/"}"#

  static func paged(_ releases: [String], next: String?) -> String {
    let cursor = next.map { #""\#($0)""# } ?? "null"
    return #"{"lang":"en","days":null,"before":null,"next_before":\#(cursor),"credit":\#(credit),"releases":[\#(releases.joined(separator: ","))]}"#
  }

  /// A response from before the history carries none of the new fields: no more pages, no credit, an
  /// original release that is not flagged, and no source link.
  @Test func aPageCarriesItsCursorCreditAndFlagsOnlyWhenTheServerSendsThem() throws {
    let old = try APIClient.decode(ModelReleasesPage.self, from: Fixtures.data("models"))
    #expect(old.nextBefore == nil && old.credit == nil)
    let before = try #require(old.releases.first)
    #expect(before.upstream && !before.flagship)
    #expect(before.models.allSatisfy { $0.sourceURL == nil })

    let flagged = #"{"id":"r","family":"F","org":"o","date":"2026-12-10","kind":"api","upstream":false,"flagship":true,"models":[{"key":"a","name":"a","source_url":"https://lab.test/post"},{"key":"b","name":"b","source_url":null}],"stories":[]}"#
    let page = try Self.page(Self.paged([flagged], next: "2026-12-10"))
    #expect(page.nextBefore == "2026-12-10")
    let release = try #require(page.releases.first)
    #expect(!release.upstream && release.flagship)
    #expect(release.models.map { $0.sourceURL?.host() } == ["lab.test", nil])
    let credit = try #require(page.credit)
    #expect(credit.link?.host() == "epoch.ai")
    #expect(credit.line(.en) == "History from Epoch AI · CC BY 4.0")
    #expect(credit.line(.vi) == "Lịch sử từ Epoch AI · CC BY 4.0")
    #expect(try Self.page(Self.paged([], next: nil)).nextBefore == nil, "null is the end of the history")
    #expect(try Self.page(#"{"next_before":"","releases":[]}"#).nextBefore == nil)
  }

  /// Show more adds the older page under the newest one. A release both pages hold (a refresh moved the
  /// cut) is listed once, at its first place, and the cursor is the older page's.
  @Test func anOlderPageFollowsTheNewestWithoutRepeatingARelease() throws {
    let newest = try Self.page(Self.paged([Self.release("a", date: "2026-12-11"), Self.release("b", date: "2026-12-09")], next: "2026-12-09"))
    let older = try Self.page(Self.paged([Self.release("b", date: "2026-12-09"), Self.release("c", date: "2026-11-30")], next: nil))
    let merged = newest.appending(older)
    #expect(merged.releases.map(\.id) == ["a", "b", "c"])
    #expect(merged.nextBefore == nil)
    #expect(newest.releases.map(\.id) == ["a", "b"], "the saved newest page is not changed")
    let more = try Self.page(Self.paged([Self.release("d", date: "2026-10-01")], next: "2026-10-01"))
    #expect(merged.appending(more).nextBefore == "2026-10-01")
    #expect(merged.credit != nil)
  }

  @Test func monthsGroupTheDaysAndNameThemInEachLanguage() throws {
    let page = try Self.page(Self.paged([
      Self.release("a", date: "2026-12-11"), Self.release("b", date: "2026-12-09"),
      Self.release("c", date: "2026-11-30"), Self.release("d", date: "2025-02-03"),
    ], next: nil))
    let months = page.byMonth
    #expect(months.map(\.id) == ["2026-12", "2026-11", "2025-02"])
    #expect(months.first?.days.map(\.date) == ["2026-12-11", "2026-12-09"], "days stay inside their month")
    #expect(months.map { $0.title(.en) } == ["December 2026", "November 2026", "February 2025"])
    #expect(months.map { $0.title(.vi) } == ["Tháng 12, 2026", "Tháng 11, 2026", "Tháng 2, 2025"])
  }

  @Test func theSubtitleNamesTheOldestMonthLoaded() throws {
    let newest = try Self.page(Self.paged([Self.release("a", date: "2026-12-11")], next: "2026-12-11"))
    #expect(newest.historySubtitle(.en) == "Back to December 2026")
    #expect(newest.historySubtitle(.vi) == "Từ tháng 12, 2026 đến nay")
    let more = try Self.page(Self.paged([Self.release("b", date: "2024-03-05")], next: nil))
    #expect(newest.appending(more).historySubtitle(.en) == "Back to March 2024")
    #expect(newest.appending(more).historySubtitle(.vi) == "Từ tháng 3, 2024 đến nay")
    #expect(try Self.page(Self.paged([], next: nil)).historySubtitle(.en) == nil, "nothing loaded, no subtitle")
  }

  // MARK: The Models filter

  private static func items(_ filter: ModelFilter) -> [String] {
    filter.queryItems.map { "\($0.name)=\($0.value ?? "")" }
  }

  @Test func noFilterAsksForNothingAndCountsNothing() {
    let none = ModelFilter.unfiltered
    #expect(none.isDefault && none.activeCount == 0 && none.queryItems.isEmpty)
    #expect(none.cacheName == nil, "the default page keeps the plain per-language file")
  }

  @Test func everyControlIsOneNamedParameterInAFixedOrder() {
    var filter = ModelFilter()
    filter.tier = .upstream
    filter.labs = ["qwen", "fernlab"]
    filter.weights = .open
    filter.context = .k200
    filter.size = .medium
    #expect(
      Self.items(filter) == [
        "filter=upstream", "labs=fernlab,qwen", "weights=open", "ctx_min=200000", "params_min=10", "params_max=100",
      ], "labs are sorted so one choice is one URL, and a range sends both its ends")
    #expect(filter.activeCount == 5, "the labs count as one control, however many are picked")
    #expect(!filter.isDefault)
    filter.taskKind = .tts
    #expect(Self.items(filter).contains("kind=tts"))
    #expect(filter.activeCount == 6)
  }

  @Test func aKindFilterIsItsOwnQueryAndAnOldSaveKeepsTheOtherChoices() {
    var filter = ModelFilter()
    filter.taskKind = .llm
    #expect(Self.items(filter) == ["kind=llm"])
    #expect(filter.activeCount == 1)
    #expect(ModelFilter.TaskKind.allCases.map(\.label) == [
      "Any", "LLM", "Decision", "TTS", "STT", "Audio", "Image", "Video",
    ])
    let old = #"{"context":"k200","labs":["fernlab"],"size":"large","tier":"upstream","weights":"open"}"#
    let kept = ModelFilter(stored: old)
    #expect(kept.tier == .upstream)
    #expect(kept.labs == ["fernlab"])
    #expect(kept.weights == .open)
    #expect(kept.context == .k200)
    #expect(kept.size == .large)
    #expect(kept.taskKind == .any)
    #expect(kept.activeCount == 5)
    #expect(ModelFilter(stored: kept.stored).taskKind == .any)
  }

  @Test func aReleaseShowsATaskKindOnlyWhenTheServerNamesOneInTheClosedSet() throws {
    func kind(_ field: String) throws -> ModelTaskKind? {
      try Self.page(
        #"{"releases":[{"id":"r","family":"F","org":"o","date":"2026-12-10","kind":"api"\#(field),"models":[\#(Self.model("a"))],"stories":[]}]}"#
      ).releases.first?.taskKind
    }
    // The extra quote is the raw-string end. Without it the JSON's closing quote is eaten and `models` is no longer a key.
    #expect(try kind(#","task_kind":"tts""#) == .tts)
    #expect(try kind(#","task_kind":"llm""#)?.label == "LLM")
    #expect(try kind("") == nil, "a response from before the field")
    #expect(try kind(#","task_kind":null"#) == nil, "an empty task is not a kind")
    #expect(try kind(#","task_kind":"embedding""#) == nil, "a kind outside the closed set is not shown")
  }

  @Test func flagshipAndUpstreamAreOneChoiceAndAllSendsNothing() {
    var filter = ModelFilter()
    filter.tier = .flagship
    #expect(Self.items(filter) == ["filter=flagship"])
    filter.tier = .all
    #expect(filter.isDefault && filter.queryItems.isEmpty)
    #expect(ModelFilter.Tier.allCases.map(\.label) == ["All", "Upstream", "Flagship"])
  }

  @Test func eachPresetSendsItsOwnBounds() {
    func items(_ edit: (inout ModelFilter) -> Void) -> [String] {
      var filter = ModelFilter()
      edit(&filter)
      return Self.items(filter)
    }
    #expect(items { $0.context = .k128 } == ["ctx_min=128000"])
    #expect(items { $0.context = .m1 } == ["ctx_min=1000000"])
    #expect(items { $0.weights = .closed } == ["weights=closed"])
    #expect(items { $0.size = .small } == ["params_max=10"], "under 10B has no lower end")
    #expect(items { $0.size = .large } == ["params_min=100"], "over 100B has no upper end")
    #expect(ModelFilter.Context.allCases.map(\.label) == ["Any", "≥128K", "≥200K", "≥1M"])
    #expect(ModelFilter.Size.allCases.map(\.label) == ["Any", "<10B", "10–100B", ">100B"])
  }

  @Test func theChoiceSurvivesALaunchAndAnOldValueIsNoFilter() {
    var filter = ModelFilter()
    filter.tier = .flagship
    filter.labs = ["fernlab"]
    filter.size = .large
    #expect(ModelFilter(stored: filter.stored) == filter)
    #expect(ModelFilter(stored: ModelFilter.unfiltered.stored).isDefault)
    #expect(ModelFilter(stored: "flagship").isDefault, "the old tab's value from before the filter sheet")
    #expect(ModelFilter(stored: "").isDefault)
  }

  @Test func eachChoiceKeepsItsOwnSavedPageUnderASafeName() throws {
    var flagship = ModelFilter()
    flagship.tier = .flagship
    var open = ModelFilter()
    open.weights = .open
    let names = try [flagship, open].map { try #require($0.cacheName) }
    #expect(names[0] != names[1])
    #expect(flagship.cacheName == names[0], "the same choice names the same file")
    #expect(names.allSatisfy { $0.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) } })
  }

  @Test func aLabPickedEarlierStaysInTheListSoItCanBeCleared() {
    let facets = [ModelLab(key: "fernlab", name: "FernLab", count: 3)]
    var filter = ModelFilter().toggling(lab: "fernlab").toggling(lab: "gone")
    #expect(filter.labs == ["fernlab", "gone"])
    #expect(filter.labChoices(facets).map(\.key) == ["fernlab", "gone"])
    filter = filter.toggling(lab: "gone")
    #expect(filter.labChoices(facets) == facets)
    #expect(filter.toggling(lab: "fernlab").labs.isEmpty, "a second tap clears it")
  }

  @Test func aPageReadsItsFacetsAndTheProductionResponseHasNone() throws {
    let body = #","facets":{"labs":[{"key":"fernlab","name":"FernLab","count":4},{"key":"bare"},{"name":"no key"}],"weights":{"open":3,"closed":1},"context":{"known":1388,"min":1,"max":2}}"#
    let page = try Self.page(String(Self.paged([], next: nil).dropLast()) + body + "}")
    let facets = try #require(page.facets)
    #expect(facets.labs.map(\.key) == ["fernlab", "bare"], "a lab with no key is dropped, one with no name uses its key")
    #expect(facets.labs.map(\.count) == [4, 0])
    #expect(facets.labs.map(\.name) == ["FernLab", "bare"])
    #expect(facets.contextKnown == 1388 && facets.offersContext)
    let old = try APIClient.decode(ModelReleasesPage.self, from: Fixtures.data("models"))
    #expect(old.facets == nil, "no facets: the Labs section is left out, the screen still works")
    let later = try Self.page(String(Self.paged([], next: nil).dropLast()) + #","facets":null}"#)
    #expect(later.facets == nil, "an older page sends null")
  }

  @Test func theContextFilterIsOfferedOnlyWhenEnoughModelsStateOne() {
    #expect(!ModelFacets(contextKnown: 1).offersContext, "1 of 1388 on production: the filter would hide nearly everything")
    #expect(!ModelFacets(contextKnown: ModelFacets.minKnownContext - 1).offersContext)
    #expect(ModelFacets(contextKnown: ModelFacets.minKnownContext).offersContext)
  }

  @Test func anAnnouncementLinkComesOnlyFromAWebAddress() throws {
    let stated = #","announcement_url":"https://lab.test/blog/fern-3""#
    #expect(try Self.models(Self.model("a", extra: stated)).first?.announcementURL?.host() == "lab.test")
    #expect(try Self.models(Self.model("b", extra: #","announcement_url":null"#)).first?.announcementURL == nil)
    #expect(try Self.models(Self.model("c", extra: #","announcement_url":"javascript:alert(1)""#)).first?.announcementURL == nil)
    #expect(try Self.models(Self.model("d")).first?.announcementURL == nil)
  }

  @Test func anUnknownKindLosesOnlyThatRelease() throws {
    let json = #"{"releases":[\#(Self.release("a", date: "2026-12-11", kind: "hosted")),\#(Self.release("b", date: "2026-12-11"))]}"#
    #expect(try Self.page(json).releases.map(\.id) == ["b"])
  }

  @Test func scoresAndARelatedModelDecodeWithoutDroppingAnOlderPage() throws {
    let score = #"{"benchmark":"aa_intelligence","source":"aa","value":40,"as_of":"2026-12-01","url":"https://artificialanalysis.ai/models/fern","cost":0.2}"#
    let related = #"{"key":"aa:old","name":"Fern-3 8B","org":"fernlab","price_in_per_m":0.5,"price_out_per_m":2,"scores":[\#(score)]}"#
    let model = #"{"key":"aa:new","name":"Fern-3","scores":[\#(score)],"related":[\#(related)]}"#
    let json = #"{"benchmark_defs":[{"id":"aa_intelligence","label":"Intelligence Index","unit":"index","higher_is_better":true,"category":"reasoning"}],"releases":[{"id":"r","family":"Fern-3","org":"fernlab","date":"2026-12-10","kind":"api","models":[\#(model)],"stories":[]}]}"#
    let page = try Self.page(json)
    #expect(page.benchmarkDefs.first?.label == "Intelligence Index")
    #expect(page.benchmarkDefs.first?.higherIsBetter == true)
    let decoded = try #require(page.releases.first?.models.first)
    #expect(decoded.scores.first?.value == 40)
    #expect(decoded.scores.first?.cost == 0.2)
    #expect(decoded.related.first?.key == "aa:old")
    let old = try APIClient.decode(ModelReleasesPage.self, from: Fixtures.data("models"))
    #expect(old.benchmarkDefs.isEmpty)
    #expect(old.releases.first?.models.first?.scores.isEmpty == true)
    #expect(old.releases.first?.models.first?.related.isEmpty == true)
  }

  @Test func relativesShareAChartAndTheCheaperHigherModelIsOnTheFrontier() throws {
    func model(_ key: String, _ name: String, _ priceIn: Double, _ priceOut: Double, _ score: Double) -> String {
      let scored = #"{"benchmark":"aa_intelligence","source":"aa","value":\#(score),"as_of":"2026-12-01"}"#
      return #"{"key":"\#(key)","name":"\#(name)","price_in_per_m":\#(priceIn),"price_out_per_m":\#(priceOut),"scores":[\#(scored)]}"#
    }
    let focus = model("new", "Fern-3", 2, 8, 40)
    let sibling = model("small", "Fern-3 8B", 0.5, 2, 50)
    let page = try Self.page(
      #"{"releases":[{"id":"r","family":"Fern-3","org":"fernlab","date":"2026-12-10","kind":"api","models":[\#(focus),\#(sibling)],"stories":[]}]}"#)
    let release = try #require(page.releases.first)
    let model = try #require(release.models.first)
    let series = ModelChartMath.series(focus: model, release: release, page: page)
    #expect(series.map(\.key) == ["new", "small"])
    let bars = ModelChartMath.bars(series, defs: [])
    #expect(bars.map(\.modelKey) == ["new", "small"])
    #expect(bars.allSatisfy { $0.source == "aa" })
    let pareto = try #require(ModelChartMath.localPareto(series, defs: []))
    #expect(pareto.points.first { $0.key == "small" }?.frontier == true)
    #expect(pareto.points.first { $0.key == "new" }?.frontier == false)
    #expect(ModelChartMath.blendedPrice(nil, 1) == nil)
  }

  @Test func aStoryFindsTheReleaseItBelongsTo() throws {
    let stories = #"[{"id":"s-1","title":"Fern-3"}]"#
    let page = try Self.page(#"{"releases":[\#(Self.release("rel-1", date: "2026-12-10", stories: stories))]}"#)
    #expect(page.releaseID(story: "s-1") == "rel-1")
    #expect(page.releaseID(story: "other") == nil)
  }

  @Test func aHeadlineNamesTheReleaseWhenTheStoryWasNotJoined() throws {
    let page = try Self.page(#"{"releases":[\#(Self.release("rel-1", date: "2026-12-10"))]}"#)
    #expect(page.releaseID(naming: ["Fern-3-8B is out"]) == "rel-1")
    #expect(page.releaseID(naming: ["Google releases a paper"]) == nil)
    #expect(page.releaseID(naming: ["Fern-3-80B is a different model"]) == nil)
  }

  @Test func aFilterLabUsesTheCuratedMarkWhenTheServerSendsNone() throws {
    let page = try Self.page(
      #"{"facets":{"labs":[{"key":"google","name":"Google","count":3},{"key":"tsinghuauniversity","name":"Tsinghua University","count":1}],"context":{"known":0}},"releases":[]}"#)
    let labs = try #require(page.facets?.labs)
    #expect(labs[0].logoURL?.absoluteString == "https://aidr.today/media/providers/google-v1.png")
    #expect(labs[1].logoURL == nil, "a lab with no curated file keeps a monogram, and does not request a missing image")
  }

  @Test func aFilterLabPrefersTheLogoTheServerSends() throws {
    let page = try Self.page(
      #"{"facets":{"labs":[{"key":"google","name":"Google","count":1,"logo":"https://cdn-avatars.huggingface.co/v1/a.png"}]},"releases":[]}"#)
    #expect(page.facets?.labs.first?.logoURL?.absoluteString == "https://cdn-avatars.huggingface.co/v1/a.png")
    #expect(LabMark.url(key: "not-a-lab") == nil)
  }

  @Test func aReleaseKeepsTheListingDescriptionReasoningAndPictures() throws {
    let json = """
    {"releases":[{"id":"r","family":"GPT-6.3 Astra","org":"OpenAI","date":"2026-12-10","kind":"api","accent_light":"#1d1d1f","accent_dark":"#ececec","models":[{"key":"a","name":"GPT-6.3 Astra","description":"A stated listing description.","reasoning":"high","announcement_url":"https://openai.com/index/gpt","announcement_image_url":"https://openai.com/a.png"},{"key":"b","name":"GPT-6.3 Astra","description":"A stated listing description.","reasoning":"low"}],"stories":[{"id":"s1","title":"Post","image_url":"https://cdn.example/p.png"},{"id":"s2","title":"Again","image_url":"https://cdn.example/p.png"}]}]}
    """
    let release = try #require(Self.page(json).releases.first)
    #expect(release.summary == "A stated listing description.")
    #expect(release.reasoning == nil, "two levels do not collapse into one")
    #expect(release.models[1].reasoning == .low)
    #expect(release.accentLight == "#1d1d1f")
    #expect(release.shots.count == 2, "the announcement and one post, not the repeated post")
    #expect(release.models[0].publishedSpecRows(.en).contains { $0.id == "reasoning" && $0.value == "High" })
  }

  @Test func percentScoresShareAHundredSoALowerBarStaysShorter() {
    #expect(ModelChartMath.barTop([96.528, 94.386, 100, 76.4]) == 100)
    #expect(ModelChartMath.barTop([0.2, 0.85]) == 1)
    #expect(ModelChartMath.barTop([120, 40]) == 120)
    #expect(ModelChartMath.barTop([]) == 1)
  }
}
