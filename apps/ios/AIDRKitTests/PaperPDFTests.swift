import AIDRKit
import Foundation
import Testing
import os

struct PaperPDFTests {
  private func derive(_ raw: String) -> String? {
    PaperPDF.url(for: URL(string: raw))?.absoluteString
  }

  /// The reader opens a PDF only where the address is known: arXiv's abstract
  /// and PDF pages share one id.
  @Test func anArxivAbstractLinkGivesItsPDF() {
    #expect(derive("https://arxiv.org/abs/2412.20138") == "https://arxiv.org/pdf/2412.20138")
    #expect(derive("https://www.arxiv.org/abs/2412.20138v2") == "https://arxiv.org/pdf/2412.20138v2")
    #expect(derive("http://arxiv.org/abs/2412.20138") == "https://arxiv.org/pdf/2412.20138")
    #expect(derive("https://arxiv.org/abs/2412.20138?context=cs#top") == "https://arxiv.org/pdf/2412.20138")
    #expect(derive("https://arxiv.org/abs/2305.1234") == "https://arxiv.org/pdf/2305.1234")
  }

  @Test func aPDFLinkKeepsItsIDAndLosesTheExtension() {
    #expect(derive("https://arxiv.org/pdf/2412.20138") == "https://arxiv.org/pdf/2412.20138")
    #expect(derive("https://arxiv.org/pdf/2412.20138v3.pdf") == "https://arxiv.org/pdf/2412.20138v3")
  }

  @Test func oldStyleIDsKeepTheirSlash() {
    #expect(derive("https://arxiv.org/abs/cs/0112017") == "https://arxiv.org/pdf/cs/0112017")
    #expect(derive("https://arxiv.org/abs/hep-th/9901001v1") == "https://arxiv.org/pdf/hep-th/9901001v1")
    #expect(derive("https://arxiv.org/abs/cs.AI/0112017") == "https://arxiv.org/pdf/cs.AI/0112017")
  }

  /// A guessed PDF address for another host would be a broken page, so none.
  @Test func nothingButArxivGetsAPDF() {
    #expect(derive("https://labwire.news/papers/2612.00042") == nil)
    #expect(derive("https://huggingface.co/papers/2412.20138") == nil)
    #expect(derive("https://arxiv.org.evil.example/abs/2412.20138") == nil)
    #expect(derive("https://evil.example/arxiv.org/abs/2412.20138") == nil)
    #expect(derive("https://arxiv.org/list/cs.AI/recent") == nil)
    #expect(derive("https://arxiv.org/abs/not-an-id") == nil)
    #expect(derive("https://arxiv.org/abs/2412.20138/../../x") == nil)
    #expect(derive("javascript:alert(1)") == nil)
    #expect(derive("ftp://arxiv.org/abs/2412.20138") == nil)
    #expect(PaperPDF.url(for: nil) == nil)
  }

  @Test func papersAskForTheirOwnPDF() throws {
    let arxiv = try #require(try PaperOfDayTests.page(#"{"papers":[\#(PaperOfDayTests.paper(date: "2026-12-10"))]}"#).papers.first)
    #expect(arxiv.pdfURL == nil, "the fixture's labwire.news link has no known PDF")
    var onArxiv = arxiv
    onArxiv.paperUrl = "https://arxiv.org/abs/2612.00001"
    #expect(onArxiv.pdfURL?.absoluteString == "https://arxiv.org/pdf/2612.00001")
  }

  // MARK: Loader

  static let pdf = Data("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n".utf8)

  private func makeLoader(_ server: StubServer) -> PaperPDFLoader {
    PaperPDFLoader(session: server.session)
  }

  @Test func theSecondOpenCostsNoRequest() async throws {
    let server = StubServer { _ in Reply(body: Self.pdf) }
    let loader = makeLoader(server)
    let url = server.base.appending(path: "pdf/2612.00001")
    #expect(await loader.cached(url) == nil)
    let first = try await loader.data(for: url)
    let second = try await loader.data(for: url)
    #expect(first == Self.pdf && second == Self.pdf)
    #expect(server.requests.count == 1, "the session cache answered the reopen")
    #expect(await loader.cached(url) == Self.pdf)
  }

  @Test func progressRisesToTheWholeFile() async throws {
    let body = Data("%PDF-1.4\n".utf8) + Data(repeating: 0x20, count: 4000)
    let server = StubServer { _ in Reply(headers: ["Content-Length": "\(body.count)"], body: body, chunk: 1000) }
    let seen = OSAllocatedUnfairLock(initialState: [Double?]())
    _ = try await makeLoader(server).data(for: server.base.appending(path: "pdf/2612.00002")) { value in
      seen.withLock { $0.append(value) }
    }
    let fractions = seen.withLock { $0 }.compactMap { $0 }
    // How many updates a reader gets is URLSession's to decide: it may hand a stubbed body over whole.
    // What a reader sees must hold either way: a known size gives a fraction, it never steps back,
    // stays within the file and ends at the whole of it.
    #expect(!fractions.isEmpty, "the announced size gives a progress to show")
    #expect(fractions == fractions.sorted() && fractions.allSatisfy { (0...1).contains($0) })
    #expect(fractions.last == 1, "the bar is full when the file is")
  }

  @Test func aFailedDownloadIsNamedAndNotCached() async throws {
    let missing = StubServer { _ in Reply(status: 404, body: Data("nope".utf8)) }
    let url = missing.base.appending(path: "pdf/2612.00099")
    let loader = makeLoader(missing)
    await #expect(throws: PaperPDFLoader.Failure.server(404)) { try await loader.data(for: url) }
    #expect(await loader.cached(url) == nil)

    let html = StubServer { _ in Reply(body: Data("<html>Captcha</html>".utf8)) }
    await #expect(throws: PaperPDFLoader.Failure.notPDF) {
      try await self.makeLoader(html).data(for: html.base.appending(path: "pdf/2612.00003"))
    }

    let offline = StubServer { _ in Reply(status: 200) }
    let dead = URL(string: "https://nobody.stub/pdf/2612.00004")!
    await #expect(throws: PaperPDFLoader.Failure.network) { try await self.makeLoader(offline).data(for: dead) }
  }

  @Test func onlyTheLastFewPDFsStayInMemory() async throws {
    let server = StubServer { _ in Reply(body: Self.pdf) }
    let loader = makeLoader(server)
    let urls = (1...(PaperPDFLoader.kept + 1)).map { server.base.appending(path: "pdf/2612.0001\($0)") }
    for url in urls { _ = try await loader.data(for: url) }
    #expect(await loader.cached(urls[0]) == nil, "the oldest made room")
    #expect(await loader.cached(urls[urls.count - 1]) != nil)
  }

  // MARK: More papers

  private static func listingJSON(_ id: String, on day: String) -> String {
    #"{"paper_id":"\#(id)","title":"Paper \#(id)","authors":[],"listed_on":"\#(day)","upvotes":5,"sources":["hf-daily"],"paper_url":"https://arxiv.org/abs/\#(id)"}"#
  }

  private func catalogPage(trending: [(String, String)], recent: [(String, String)], picks: [String] = []) throws -> PapersPage {
    let t = trending.map { Self.listingJSON($0.0, on: $0.1) }.joined(separator: ",")
    let r = recent.map { Self.listingJSON($0.0, on: $0.1) }.joined(separator: ",")
    let p = picks.map { PaperOfDayTests.paper(date: $0).replacingOccurrences(of: "2612.00001", with: "pick-\($0)") }.joined(separator: ",")
    return try PaperOfDayTests.page(#"{"papers":[\#(p)],"catalog":{"trending":[\#(t)],"recent":[\#(r)]}}"#)
  }

  private func find(_ page: PapersPage, _ id: String) throws -> PaperListing {
    try #require(((page.catalog?.trending ?? []) + (page.catalog?.recent ?? [])).first { $0.paperId == id })
  }

  /// The screenshot's case: a trending paper listed on a day nothing else was.
  @Test func aPaperAloneOnItsDayGetsTheTrendingListThenTheRecentOnes() throws {
    let page = try catalogPage(
      trending: [("t1", "2024-12-28"), ("t2", "2026-12-11")],
      recent: [("r1", "2026-12-10"), ("r2", "2026-12-09")])
    let more = page.more(than: try find(page, "t1"))
    #expect(more.map(\.id) == ["listing-t2", "listing-r1", "listing-r2"], "not itself, trending first")
  }

  @Test func theSameDayComesFirstAndNothingRepeats() throws {
    let page = try catalogPage(
      trending: [("t1", "2026-12-11"), ("t2", "2026-12-10")],
      recent: [("t1", "2026-12-11"), ("r1", "2026-12-10"), ("r2", "2026-12-11")])
    let more = page.more(than: try find(page, "r2"))
    #expect(more.map(\.id) == ["listing-t1", "listing-t2", "listing-r1"], "the day's papers, then trending, then recent")
  }

  @Test func theDailyPicksFillWhatTheCatalogLacksAndTheCapHolds() throws {
    let alone = try catalogPage(trending: [("t1", "2026-12-11")], recent: [], picks: ["2026-12-10", "2026-12-09"])
    let more = alone.more(than: try find(alone, "t1"))
    #expect(more.map(\.id) == ["pick-2026-12-10", "pick-2026-12-09"], "a catalog of one still leaves the picks")

    let many = try catalogPage(
      trending: (1...4).map { ("t\($0)", "2026-12-11") }, recent: (1...4).map { ("r\($0)", "2026-12-10") })
    #expect(many.more(than: try find(many, "t1")).count == 6)
    #expect(many.more(than: try find(many, "t1"), limit: 2).count == 2)
  }

  @Test func aCatalogOfOneWithNoPicksInventsNothing() throws {
    let lone = try PaperOfDayTests.page(#"{"papers":[],"catalog":{"trending":[\#(Self.listingJSON("t1", on: "2024-12-28"))],"recent":[]}}"#)
    let paper = try #require(lone.catalog?.trending.first)
    #expect(lone.more(than: paper).isEmpty, "nothing else exists, so nothing is invented")
  }
}
