import AIDRKit
import CoreGraphics
import Foundation
import Testing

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

  static func explainer(figure: String) -> String {
    #"{"tldr":"T","problem":"P","idea":"I","steps":["S1","S2"],"result":"R","limits":"L","figure":\#(figure)}"#
  }

  @Test func aFigureIsOptionalAndNeverCostsTheExplainer() throws {
    let flow = #"{"kind":"flow","caption":"C","stages":[[{"id":"in","label":"Frames"}],[{"id":"kda","label":"KDA","detail":"Fixed state"},{"id":"mota","label":"MoTA"}]],"edges":[{"from":"in","to":"kda"},{"from":"in","to":"mota"}]}"#
    let compare = #"{"kind":"compare","caption":"C","baseline":"Old","method":"New","rows":[{"aspect":"Memory","baseline":"Grows","method":"Fixed"},{"aspect":"Tokens","baseline":"All","method":"Fewer"}]}"#
    let unknown = #"{"kind":"svg","caption":"C","markup":"<svg/>"}"#
    let broken = #"{"kind":"flow","caption":"C"}"#
    let json = #"{"papers":[\#(Self.paper(date: "2026-12-12", en: Self.explainer(figure: flow), vi: Self.explainer(figure: compare))),\#(Self.paper(date: "2026-12-11", en: Self.explainer(figure: unknown), vi: Self.explainer(figure: broken))),\#(Self.paper(date: "2026-12-10"))]}"#
    let page = try Self.page(json)
    #expect(page.papers.map(\.date) == ["2026-12-12", "2026-12-11", "2026-12-10"])
    guard case let .flow(_, stages, edges) = page.papers[0].explainer(.en)?.figure else {
      Issue.record("the flow figure decodes")
      return
    }
    #expect(stages.map { $0.map(\.id) } == [["in"], ["kda", "mota"]])
    #expect(PaperFigure.next(of: "in", stages: stages, edges: edges) == ["KDA", "MoTA"])
    if case let .compare(_, baseline, method, rows) = page.papers[0].explainer(.vi)?.figure {
      #expect(baseline == "Old" && method == "New" && rows.count == 2)
    } else {
      Issue.record("the compare figure decodes")
    }
    #expect(page.papers[1].explainer(.en)?.tldr == "T", "an unknown kind keeps the explainer")
    #expect(page.papers[1].explainer(.en)?.figure == nil)
    #expect(page.papers[1].explainer(.vi)?.figure == nil, "a broken figure keeps the explainer")
    #expect(page.papers[1].explainer(.vi)?.tldr == "T")
    #expect(page.papers[2].explainer(.en)?.figure == nil, "rows written before figures read as before")
  }

  @Test func aFindingDecodesByKindAndNeverCostsThePaper() throws {
    let scatter = #"{"kind":"scatter","title":"T","caption":"C","x":{"label":"Cost","unit":"USD"},"y":{"label":"Solved","unit":"%"},"points":[{"label":"A","x":1029,"y":51.66},{"label":"B","x":1731,"y":73.05,"main":true}]}"#
    let dots = #"{"kind":"dots","title":"T","caption":"C","total":41,"filled":30,"says":"S","split":null}"#
    let tooMany = #"{"kind":"dots","title":"T","caption":"C","total":41,"filled":50,"says":"S","split":null}"#
    let shortLine = #"{"kind":"lines","title":"T","caption":"C","x":{"label":"Size","ticks":["1K","2K","4K"]},"y":{"label":"Right","unit":"%"},"series":[{"label":"A","values":[1,2]}]}"#
    func paper(_ date: String, en: String, vi: String) -> String {
      String(Self.paper(date: date).dropLast()) + #","findings":{"en":\#(en),"vi":\#(vi)}}"#
    }
    let page = try Self.page(
      #"{"papers":[\#(paper("2026-12-12", en: scatter, vi: dots)),\#(paper("2026-12-11", en: tooMany, vi: shortLine)),\#(Self.paper(date: "2026-12-10"))]}"#)
    #expect(page.papers.count == 3)
    guard case let .scatter(x, _, points) = page.papers[0].finding(.en)?.picture else {
      Issue.record("the cost chart decodes")
      return
    }
    #expect(x.title == "Cost, USD" && points.map(\.main) == [nil, true])
    #expect(page.papers[0].finding(.vi)?.picture == .dots(total: 41, filled: 30, says: "S", split: nil))
    #expect(page.papers[1].finding(.en) == nil, "more filled than there are is not drawn")
    #expect(page.papers[1].finding(.vi) == nil, "a line with a value missing is not drawn")
    #expect(page.papers[2].findings == nil)
  }

  @Test func aFindingAxisCoversItsValuesInRoundSteps() {
    let cost = FindingScale([1029, 1368, 3051, 1731], fromZero: true)
    #expect(!cost.isLog && cost.ticks == [0, 1000, 2000, 3000, 4000])
    let wide = FindingScale([1, 10, 50], fromZero: true)
    #expect(wide.isLog && wide.ticks == [1, 10, 100])
    #expect(abs(wide.at(10) - 0.5) < 0.001)
    let same = FindingScale([5, 5], fromZero: false)
    #expect((0...1).contains(same.at(5)))
  }

  @Test func aFindingNameNeverCoversAnotherDot() throws {
    let box = CGRect(x: 0, y: 0, width: 200, height: 100)
    let dots = [CGPoint(x: 100, y: 50), CGPoint(x: 130, y: 50), CGPoint(x: 195, y: 50)]
    let spots = FindingLabels.place(
      dots: dots, sizes: .init(repeating: CGSize(width: 60, height: 14), count: 3), first: 0, in: box)
    let first = try #require(spots[0])
    #expect(first.maxX < 100, "the next dot is on the right, so the name goes left")
    for (index, spot) in spots.enumerated() {
      guard let spot else { continue }
      #expect(box.contains(spot))
      #expect(!dots.indices.contains { $0 != index && spot.contains(dots[$0]) })
    }
  }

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

  static let related = #""related_news":[{"id":"s1","title":"Lab ships Sparse routers","title_vi":"Phòng lab ra mắt Sparse routers","published_at":1796000000,"image_url":"https://example.com/s1.jpg"},{"id":"s2","title":"Only in English","title_vi":null,"published_at":1795000000}],"models":[{"key":"hf:lab/router-7b","name":"Router-7B","org":"lab","url":"https://huggingface.co/lab/Router-7B"}]"#

  /// The owner asked for each paper's news and the models that use it: the
  /// pick carries both, and a VI reader never sees an English-only headline.
  @Test func aPickCarriesItsRelatedNewsAndModels() throws {
    let row = String(Self.paper(date: "2026-12-10").dropLast()) + "," + Self.related + "}"
    let paper = try #require(try Self.page(#"{"papers":[\#(row)]}"#).papers.first)
    #expect(paper.relatedNews.map(\.id) == ["s1", "s2"])
    #expect(paper.relatedNews.compactMap { $0.title(.vi) } == ["Phòng lab ra mắt Sparse routers"])
    #expect(paper.relatedNews.compactMap { $0.title(.en) }.count == 2)
    #expect(paper.models.first?.webURL?.host() == "huggingface.co")
    // A story with an image gets a thumbnail; one without keeps its text row.
    let base = URL(string: "https://aidr.today")!
    #expect(paper.relatedNews[0].thumbURL(base: base) != nil)
    #expect(paper.relatedNews[1].thumbURL(base: base) == nil)
  }

  /// The public payload carries the paper's own abstract. A stub is kept on the
  /// model and hidden; a missing field (an older server) reads as nil.
  @Test func anAbstractDecodesAndAShortOneStaysHidden() throws {
    let sentence = "We train a tiny model that routes each token before the decoder runs."
    let row = String(Self.paper(date: "2026-12-10").dropLast()) + #","abstract":"  \#(sentence)  "}"#
    let paper = try #require(try Self.page(#"{"papers":[\#(row)]}"#).papers.first)
    #expect(paper.abstract == "  \(sentence)  ")
    #expect(paper.readableAbstract == sentence)
    #expect(paper.previewExcerpt(.en) == sentence)
    #expect(paper.shortAbstract == sentence, "one sentence stays whole")
    let long = "First claim is short. Second claim is also short. The rest of the abstract keeps going."
    #expect(
      PaperOfDay.shortAbstract(long) == "First claim is short. Second claim is also short.",
      "the page shows two sentences, not the whole abstract")
    let stub = String(Self.paper(date: "2026-12-09").dropLast()) + #","abstract":"abs"}"#
    let short = try #require(try Self.page(#"{"papers":[\#(stub)]}"#).papers.first)
    #expect(short.abstract == "abs")
    #expect(short.readableAbstract == nil)
    #expect(short.previewExcerpt(.en) == "T", "with no sentence, the preview uses the one-line explainer")
    #expect(short.previewExcerpt(.vi) == nil, "and never the other language")
    let older = try #require(try Self.page(#"{"papers":[\#(Self.paper(date: "2026-12-08"))]}"#).papers.first)
    #expect(older.abstract == nil)
    #expect(older.readableAbstract == nil)
  }

  /// Read more on a Vietnamese summary used to swap it for the English abstract.
  @Test func readMoreStaysInTheReadersLanguage() throws {
    let abstract = "First claim is short. Second claim is also short. The rest of the abstract keeps going for a while."
    let vi = Self.explainer.replacingOccurrences(of: #""tldr":"T""#, with: #""tldr":"Tóm tắt""#)
    func paper(en: String, vi: String) throws -> PaperOfDay {
      let row = String(Self.paper(date: "2026-12-10", en: en, vi: vi).dropLast()) + #","abstract":"\#(abstract)"}"#
      return try #require(try Self.page(#"{"papers":[\#(row)]}"#).papers.first)
    }
    let both = try paper(en: Self.explainer, vi: vi)
    #expect(both.summary(.vi) == "Tóm tắt")
    #expect(both.fullSummary(.vi) == "Tóm tắt")
    #expect(both.summary(.en) == "T")
    #expect(both.fullSummary(.en) == abstract)
    let neither = try paper(en: "null", vi: "null")
    #expect(neither.summary(.vi) == nil, "no Vietnamese yet: the not-ready note, not the English abstract")
    #expect(neither.fullSummary(.vi) == nil)
    #expect(neither.summary(.en) == "First claim is short. Second claim is also short.")
    #expect(neither.fullSummary(.en) == abstract)
  }

  /// The paper page must not cut a number in half: "2.4" is not two sentences.
  @Test func aDotInsideANumberDoesNotEndASentence() {
    #expect(
      PaperOfDay.shortAbstract("First claim. It gains 2.4 points. The rest keeps going.")
        == "First claim. It gains 2.4 points.")
    #expect(PaperOfDay.shortAbstract("It gains 2.4 points.") == "It gains 2.4 points.")
  }

  /// A server from before the catalog sends neither field: nothing is lost.
  @Test func anOlderResponseHasNoRelationsAndNoCatalog() throws {
    let page = try APIClient.decode(PapersPage.self, from: Fixtures.data("papers"))
    #expect(page.catalog == nil)
    #expect(page.papers.allSatisfy { $0.relatedNews.isEmpty && $0.models.isEmpty })
  }

  /// The catalog lists trending papers, then the recent ones not already shown;
  /// a bad row is dropped, not the whole catalog.
  @Test func theCatalogDecodesAndSkipsTrendingInRecent() throws {
    let listing = { (id: String, upvotes: Int) in
      #"{"paper_id":"\#(id)","title":"Paper \#(id)","authors":["Ann Lee"],"listed_on":"2026-12-11","upvotes":\#(upvotes),"sources":["hf-daily"],"paper_url":"https://arxiv.org/abs/\#(id)",\#(Self.related)}"#
    }
    let json = #"{"papers":[],"catalog":{"trending":[\#(listing("2612.1", 90))],"recent":[\#(listing("2612.1", 90)),\#(listing("2612.2", 40)),{"paper_id":1}]}}"#
    let catalog = try #require(try Self.page(json).catalog)
    #expect(catalog.trending.map(\.paperId) == ["2612.1"])
    #expect(catalog.recent.count == 2)
    #expect(catalog.moreRecent.map(\.paperId) == ["2612.2"])
    #expect(catalog.recent[1].models.first?.name == "Router-7B")
    #expect(catalog.recent[1].paperURL?.host() == "arxiv.org")
  }
}
