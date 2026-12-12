import AIDRKit
import Foundation
import Testing

struct MediaReportTests {
  @Test func theReportIsAJSONPostOfTheStoryKindAndURL() throws {
    let reporter = MediaReporter(api: APIClient(seen: nil))
    let picture = try #require(URL(string: "https://example.com/a.jpg"))
    let request = try #require(reporter.request(itemID: "abc123", kind: .image, url: picture))
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path() == "/api/report")
    #expect(request.value(forHTTPHeaderField: ClientIdentity.headerName)?.hasPrefix("ios/") == true)
    let body = try #require(request.httpBody)
    let json = try #require(try JSONSerialization.jsonObject(with: body) as? [String: String])
    #expect(json == ["item_id": "abc123", "kind": "image", "url": "https://example.com/a.jpg"])
  }

  @Test func aVideoReportSaysVideo() throws {
    let reporter = MediaReporter(api: APIClient(seen: nil))
    let video = try #require(URL(string: "https://example.com/a.mp4"))
    let body = try #require(reporter.request(itemID: "abc123", kind: .video, url: video)?.httpBody)
    let json = try #require(try JSONSerialization.jsonObject(with: body) as? [String: String])
    #expect(json["kind"] == "video")
  }
}
