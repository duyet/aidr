@testable import AIDRKit
import Foundation
import Testing
import UIKit

struct SourceMarkTests {
  @Test func knownHostsGoByTheirOwnName() {
    #expect(SourceMarks.mark(host: "news.ycombinator.com")?.name == "Hacker News")
    #expect(SourceMarks.mark(host: "www.TheVerge.com")?.name == "The Verge")
    #expect(SourceMarks.mark(url: "https://www.techmeme.com/261210/p1")?.asset == "mark-techmeme")
  }

  @Test func aliasesShareOneMark() {
    #expect(SourceMarks.mark(host: "twitter.com")?.id == "x")
    #expect(SourceMarks.mark(host: "blog.github.com")?.id == "github")
    #expect(SourceMarks.mark(host: "developer.nvidia.com")?.id == "nvidia")
    #expect(SourceMarks.mark(host: "blogs.nvidia.com")?.id == "nvidia")
    #expect(SourceMarks.mark(host: "developers.googleblog.com")?.id == "google")
    #expect(SourceMarks.mark(host: "machinelearning.apple.com")?.id == "apple")
    #expect(SourceMarks.mark(host: "deepmind.google")?.id == "deepmind")
  }

  @Test func suffixesMatchOnADotOnly() {
    #expect(SourceMarks.mark(host: "notgithub.com")?.asset == nil)
    #expect(SourceMarks.mark(host: "someone.github.io")?.asset == nil)
    #expect(SourceMarks.mark(host: "fakeopenai.com")?.name == "fakeopenai.com")
  }

  @Test func unknownHostsGetALetterTile() throws {
    let mark = try #require(SourceMarks.mark(host: "www.labwire.news"))
    #expect(mark.asset == nil)
    #expect(mark.name == "labwire.news")
    #expect(mark.letter == "L")
    #expect(SourceMarks.mark(host: "") == nil)
    #expect(SourceMarks.mark(host: nil) == nil)
  }

  @Test func letterTileInkIsStable() throws {
    let a = try #require(SourceMarks.mark(host: "labwire.news"))
    let b = try #require(SourceMarks.mark(host: "LABWIRE.news"))
    #expect(a.tint == b.tint)
    #expect(a.tint == Topic.color(forTag: "labwire.news"))
  }

  @Test func hostsWithoutAnIconKeepTheirName() throws {
    let simon = try #require(SourceMarks.mark(host: "simonwillison.net"))
    #expect(simon.name == "Simon Willison")
    #expect(simon.asset == nil)
  }

  @Test func everyBundledMarkIsInTheAssetCatalog() {
    for key in SourceMarks.bundled {
      #expect(UIImage(named: "mark-\(key)") != nil, "mark-\(key) is not in the asset catalog")
    }
    #expect(SourceMarks.credits.count == SourceMarks.bundled.count)
    #expect(SourceMarks.credits.contains("Hacker News"))
    #expect(SourceMarks.mark(url: "https://anyrouter.dev/model/x")?.asset == "mark-anyrouter")
    #expect(!SourceMarks.credits.contains("Simon Willison"))
  }

  @Test func theStackHasTheArticlesPublisherFirst() throws {
    let json = """
      {"id":"a1","url":"https://www.theverge.com/x","title":"T","tags":[],
       "sources":[
        {"kind":"source","url":"https://www.theverge.com/x"},
        {"kind":"source","author":"@a","url":"https://x.com/a/status/1"},
        {"kind":"source","author":"@b","url":"https://x.com/b/status/2"},
        {"kind":"discussion","author":"hn","url":"https://news.ycombinator.com/item?id=1"},
        {"kind":"support","url":"https://github.com/o/r"}]}
      """
    let item = try APIClient.decode(Item.self, from: Data(json.utf8))
    #expect(SourceMarks.stack(item).map(\.id) == ["theverge", "x", "hn"])
    #expect(SourceMarks.stack(item, limit: 5).map(\.id) == ["theverge", "x", "hn", "github"])
  }
}
