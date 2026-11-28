import AIDRKit
import Foundation
import Testing

struct ThumbURLTests {
  private let base = URL(string: "https://aidr.today")!

  @Test func theImageRidesInTheQueryEncoded() throws {
    let url = try #require(ThumbURL.url(base: base, itemId: "abc", image: "https://cdn.example.com/a b.jpg?x=1&y=2"))
    #expect(url.host() == "aidr.today")
    #expect(url.path() == "/api/thumb/abc")
    #expect(url.absoluteString.hasSuffix("u=https%3A%2F%2Fcdn.example.com%2Fa%20b.jpg%3Fx%3D1%26y%3D2"))
  }

  @Test func noImageOrNoStoryIsNoThumbnail() {
    #expect(ThumbURL.url(base: base, itemId: "abc", image: nil) == nil)
    #expect(ThumbURL.url(base: base, itemId: "abc", image: "") == nil)
    #expect(ThumbURL.url(base: base, itemId: "", image: "https://x.test/a.jpg") == nil)
  }

  @Test func digestRowsUseTheirOwnPictureOwner() throws {
    let json = """
      {"tldr":{"date":"2026-11-28","bulletsEn":[
        {"text":"one","itemIds":["aaa","bbb"],"imageUrl":"https://x.test/b.jpg","imageItemId":"bbb"},
        {"text":"two","itemIds":["ccc"]},
        {"text":"three","itemIds":[]}],"bulletsVi":[]},
       "days":[{"date":"2026-11-28","items":[{"id":"ccc","imageUrl":"https://x.test/c.jpg"}]}]}
      """
    let feed = try JSONDecoder().decode(Feed.self, from: Data(json.utf8))
    let thumbs = ThumbURL.digest(feed, lang: .en, base: base)
    #expect(thumbs[1]?.path() == "/api/thumb/bbb")
    #expect(thumbs[2]?.path() == "/api/thumb/ccc")
    #expect(thumbs[3] == nil)
  }
}
