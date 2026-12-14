import AIDRKit
import Foundation
import Testing

struct PaperThumbnailTests {
  static let proxy = "/api/paper-thumb/2612.11463?v=0123abcd"

  static func page(_ thumb: String?) throws -> PapersPage {
    let field = thumb.map { #","thumbnail_url":\#($0)"# } ?? ""
    let json = #"""
      {"papers":[{"date":"2026-12-11","item_id":"abc12345def","paper_id":"2612.11463","title":"CausalViT: A Native Causal Vision Encoder","authors":[],"paper_url":"https://arxiv.org/abs/2612.11463"\#(field)}],
       "catalog":{"trending":[{"paper_id":"2612.15631","title":"Qwen SVG","authors":[],"listed_on":"2026-12-11","upvotes":56,"sources":["hf-daily"],"paper_url":"https://arxiv.org/abs/2612.15631","thumbnail_url":"/api/paper-thumb/2612.15631?v=89abcdef"}],
                  "recent":[{"paper_id":"2612.17246","title":"Latent Knowledge","authors":[],"listed_on":"2026-12-10","upvotes":9,"sources":["hf-daily"],"paper_url":"https://arxiv.org/abs/2612.17246"}]}}
      """#
    return try APIClient.decode(PapersPage.self, from: Data(json.utf8))
  }

  @Test func thePaperOfTheDayAndEveryCatalogRowCarryTheProxyPath() throws {
    let page = try Self.page(#""\#(Self.proxy)""#)
    let pick = try #require(page.papers.first)
    #expect(pick.thumbnailUrl == Self.proxy)
    #expect(pick.thumbnailURL?.absoluteString == "https://aidr.today\(Self.proxy)", "a relative path resolves against the server")
    let trending = try #require(page.catalog?.trending.first)
    #expect(trending.thumbnailURL?.path() == "/api/paper-thumb/2612.15631")
  }

  @Test func aPaperWithNoPictureStillDecodesAndHasNoURL() throws {
    let page = try Self.page(nil)
    #expect(page.papers.first?.thumbnailUrl == nil, "an older server sends no field")
    #expect(page.papers.first?.thumbnailURL == nil)
    #expect(page.catalog?.recent.first?.thumbnailURL == nil)
    let explicitNull = try Self.page("null")
    #expect(explicitNull.papers.count == 1, "null keeps the row")
    #expect(explicitNull.papers.first?.thumbnailURL == nil)
  }

  @Test func theProductionFixtureFromBeforeThumbnailsStillDecodes() throws {
    let page = try APIClient.decode(PapersPage.self, from: Fixtures.data("papers"))
    #expect(!page.papers.isEmpty)
    #expect(page.papers.allSatisfy { $0.thumbnailURL == nil })
  }

  @Test func aWrongTypeLosesOnlyThePicture() throws {
    let page = try Self.page("42")
    #expect(page.papers.count == 1)
    #expect(page.papers.first?.thumbnailURL == nil)
  }

  @Test func onlyTheServersOwnProxyIsEverLoaded() {
    #expect(PaperThumbnail.url("https://arxiv.org/html/2612.11463v1/x.png") == nil, "never the publisher")
    #expect(PaperThumbnail.url("http://aidr.today/api/paper-thumb/2612.11463") == nil, "https only")
    #expect(PaperThumbnail.url("https://evil.example/api/paper-thumb/2612.11463") == nil, "only the server's host")
    #expect(PaperThumbnail.url("/api/other/2612.11463") == nil, "only the proxy path")
    #expect(PaperThumbnail.url("") == nil)
    #expect(PaperThumbnail.url(nil) == nil)
    #expect(PaperThumbnail.url("/api/paper-thumb/2612.11463?v=1")?.host() == "aidr.today")
  }

  @Test func theTileIsTheTitlesInitialsOnAColorThatNeverChanges() {
    #expect(PaperThumbnail.initials("CausalViT: A Native Causal Vision Encoder") == "CA")
    #expect(PaperThumbnail.initials("Seoul Drive Model") == "SD")
    #expect(PaperThumbnail.initials("Cảnh báo sớm") == "CB")
    #expect(PaperThumbnail.initials("Single") == "S")
    #expect(PaperThumbnail.initials("  ::  ") == "?")
    #expect(PaperThumbnail.tileColor(paperId: "2612.05429") == PaperThumbnail.tileColor(paperId: "2612.05429"))
    #expect(PaperThumbnail.tileColor(paperId: "2612.05429") == Topic.color(forTag: "2612.05429"))
    #expect(Topic.palette.contains(PaperThumbnail.tileColor(paperId: nil)))
  }
}
