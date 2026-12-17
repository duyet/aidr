import AIDRKit
import Foundation
import Testing

@testable import AIDR

struct ContributeClientTests {
  private static func defaults() -> UserDefaults {
    UserDefaults(suiteName: "contribute-" + UUID().uuidString)!
  }

  @Test func theInstallIdIsAUUIDMadeOnceAndKept() {
    let defaults = Self.defaults()
    let first = AnonymousInstallID.current(defaults)
    #expect(UUID(uuidString: first) != nil)
    #expect(AnonymousInstallID.current(defaults) == first)
  }

  @Test func aSuggestionIsAJSONPostOfTheLinkAndInstallId() throws {
    let client = ContributeClient(api: APIClient(seen: nil))
    let link = try #require(URL(string: "https://example.com/story"))
    let id = "11111111-1111-4111-8111-111111111111"
    let request = try #require(client.request(url: link, anonymousID: id, token: nil))
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path() == "/api/contribute")
    #expect(request.value(forHTTPHeaderField: "Authorization") == nil)
    let body = try #require(request.httpBody)
    let json = try #require(try JSONSerialization.jsonObject(with: body) as? [String: String])
    #expect(json == ["anonymous_id": id, "url": "https://example.com/story"])
  }

  @Test func aSignedInSuggestionAlsoSendsTheSession() throws {
    let client = ContributeClient(api: APIClient(seen: nil))
    let link = try #require(URL(string: "https://example.com/story"))
    let request = try #require(
      client.request(url: link, anonymousID: "11111111-1111-4111-8111-111111111111", token: "session"))
    #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer session")
  }

  @Test func theSheetStillParsesAPastedLink() {
    #expect(ContributeLink.parse("https://example.com/story")?.absoluteString == "https://example.com/story")
    #expect(ContributeLink.parse("example.com/bai-viet")?.absoluteString == "https://example.com/bai-viet")
    #expect(ContributeLink.parse("see https://example.com/a please")?.absoluteString == "https://example.com/a")
    #expect(ContributeLink.parse("not a link") == nil)
    #expect(ContributeLink.parse("ftp://example.com/file") == nil)
  }

  @Test func theShareExtensionPrefersAPublicURLThenText() {
    let link = "https://example.com/story"
    #expect(ContributeLink.choose(urls: [link], texts: ["not a link"])?.absoluteString == link)
    #expect(
      ContributeLink.choose(urls: ["ftp://example.com/file"], texts: ["see https://example.com/a"])?.absoluteString
        == "https://example.com/a")
    #expect(ContributeLink.choose(urls: [], texts: ["not a link"]) == nil)
    #expect(ContributeLink.choose(urls: ["http://localhost/x"], texts: []) == nil)
  }
}
