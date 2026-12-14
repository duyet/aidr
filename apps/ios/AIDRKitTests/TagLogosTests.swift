import AIDRKit
import Foundation
import Testing

struct TagLogosTests {
  private let body = Data("""
    {"logos":{"openai":"https://aidr.today/media/providers/openai-v1.png","open-ai":"https://aidr.today/media/providers/openai-v1.png","cursor":"https://www.google.com/s2/favicons?domain=cursor.com&sz=64","bad":"http://insecure.example/x.png"}}
    """.utf8)

  @Test func decodesTheMapAndKeepsOnlyHTTPSURLs() throws {
    let logos = try TagLogos.decode(body)
    #expect(logos.url(for: "openai")?.lastPathComponent == "openai-v1.png")
    #expect(logos.url(for: "bad") == nil)
  }

  @Test func aliasesAndSpellingsResolveToTheEntityLogo() throws {
    let logos = try TagLogos.decode(body)
    #expect(logos.url(for: "Open-AI") == logos.url(for: "openai"))
    #expect(logos.url(for: "Open AI") == logos.url(for: "openai"))
  }

  @Test func unknownTagsGetNoLogo() throws {
    let logos = try TagLogos.decode(body)
    #expect(logos.url(for: "devtools") == nil)
    #expect(logos.url(for: "") == nil)
    #expect(TagLogos.empty.url(for: "openai") == nil)
  }

  @Test func aBodyWithoutLogosFailsToDecode() {
    #expect(throws: (any Error).self) { try TagLogos.decode(Data("{}".utf8)) }
  }
}
