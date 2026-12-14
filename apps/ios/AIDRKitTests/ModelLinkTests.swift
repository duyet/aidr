import AIDRKit
import Foundation
import Testing

struct ModelLinkTests {
  static func release(
    weights: String? = nil, api: String? = nil, anyrouter: String? = nil, announcement: String? = nil, stories: String = "[]"
  ) throws -> ModelRelease {
    func field(_ name: String, _ value: String?) -> String { value.map { #""\#(name)":"\#($0)","# } ?? "" }
    let json = #"""
    {"id":"r","family":"Fern-3","org":"fernlab","date":"2026-12-01","released_at":1796120985,"kind":"open-weight",
     "models":[{"key":"k","name":"Fern-3-8B","kind":"open-weight",\#(field("weights_url", weights))\#(field("api_url", api))\#(field("anyrouter_url", anyrouter))\#(field("announcement_url", announcement))"released_at":1796120985}],
     "stories":\#(stories)}
    """#
    return try APIClient.decode(ModelRelease.self, from: Data(json.utf8))
  }

  @Test func anyRouterWearsItsOwnMarkAndIsReadAsAnyRouter() throws {
    let link = try #require(try Self.release(anyrouter: "https://anyrouter.dev/model/fernlab/fern-3-8b").links.first)
    #expect(link.kind == .anyrouter)
    #expect(link.logo == .asset("mark-anyrouter"))
    #expect(link.accessibilityLabel(.vi) == "AnyRouter", "the text already says AnyRouter: not read twice")
  }

  @Test func aLinkWearsTheFaviconOfItsSite() throws {
    let link = try #require(try Self.release(weights: "https://huggingface.co/fernlab/fern-3").links.first)
    #expect(link.logo == .favicon(URL(string: "https://www.google.com/s2/favicons?domain=huggingface.co&sz=64")!))
    #expect(link.accessibilityLabel(.en) == "Weights, Hugging Face")
  }

  @Test func faviconURLNamesOnlyTheHostLowercased() throws {
    let url = try #require(ModelLinks.faviconURL(for: URL(string: "https://OpenAI.com/index/gpt-6?x=1#top")!))
    #expect(url.absoluteString == "https://www.google.com/s2/favicons?domain=openai.com&sz=64")
    #expect(ModelLinks.faviconURL(for: URL(string: "mailto:a@b.c")!) == nil, "no host, no favicon")
  }

  @Test func anUnknownHostKeepsTheLabNameForVoiceOver() throws {
    let link = try #require(try Self.release(api: "https://labwire.news/api").links.first)
    #expect(link.logo == .favicon(URL(string: "https://www.google.com/s2/favicons?domain=labwire.news&sz=64")!))
    #expect(link.logoName == "fernlab")
    #expect(link.accessibilityLabel(.vi) == "Trang API, fernlab")
  }

  @Test func pillsKeepTheirOrderAndOnlyExistWhenTheReleaseHasTheLink() throws {
    let all = try Self.release(
      weights: "https://huggingface.co/a", api: "https://labwire.news/a", anyrouter: "https://anyrouter.dev/m",
      announcement: "https://labwire.news/post").links
    #expect(all.map(\.kind) == [.announcement, .weights, .api, .anyrouter])
    #expect(try Self.release().links.isEmpty)
  }

  @Test func aStoryThumbnailExistsOnlyWhenTheServerSendsAnImage() throws {
    let release = try Self.release(
      stories: #"[{"id":"abc123","title":"A","title_lang":"en","image_url":"https://img.example/p.jpg"},{"id":"def456","title":"B","title_lang":"en","image_url":null},{"id":"ghi789","title":"C","title_lang":"en"}]"#)
    let thumbs = release.stories.map { $0.thumbURL(base: URL(string: "https://aidr.today")!) }
    #expect(thumbs[0]?.absoluteString == "https://aidr.today/api/thumb/abc123?u=https%3A%2F%2Fimg.example%2Fp.jpg")
    #expect(thumbs[1] == nil && thumbs[2] == nil, "no image, no thumbnail and no placeholder")
  }
}

private extension ModelRelease {
  var links: [ModelLink] { ModelLinks.links(for: self) }
}
