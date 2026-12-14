import Foundation
import Testing

@testable import AIDRKit

struct ReaderReportTests {
  private func body(_ report: ReaderReport) throws -> [String: Any] {
    let data = try #require(ReaderReporter(api: APIClient(seen: nil)).request(report)?.httpBody)
    return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
  }

  @Test func aSummaryReportCarriesTheLengthAndVersionOnScreen() throws {
    let report = ReaderReport(
      target: .summary, reason: "too_long", itemID: "abc", lang: .vi, length: .veryShort, promptVersion: 3)
    let request = try #require(ReaderReporter(api: APIClient(seen: nil)).request(report))
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path() == "/api/report")
    let json = try body(report)
    #expect(json["v"] as? Int == 2)
    #expect(json["target"] as? String == "summary")
    #expect(json["reason"] as? String == "too_long")
    #expect(json["item_id"] as? String == "abc")
    #expect(json["lang"] as? String == "vi")
    #expect(json["length"] as? String == "very_short")
    #expect(json["prompt_version"] as? Int == 3)
    #expect(Set(json.keys) == ["v", "target", "reason", "item_id", "lang", "length", "prompt_version"])
  }

  @Test func aPictureReportKeepsTheMediaURLAndNothingTheServerRejects() throws {
    let report = ReaderReport(
      target: .picture, reason: "wrong_picture", itemID: "abc", length: .medium,
      mediaURL: URL(string: "https://example.com/a.jpg"), note: "ignored")
    let json = try body(report)
    #expect(json["media_url"] as? String == "https://example.com/a.jpg")
    #expect(json["length"] == nil, "a key the target does not take is a 400")
    #expect(json["note"] == nil)
  }

  @Test func onlyFeedbackSendsANote() throws {
    let json = try body(ReaderReport(target: .feedback, reason: "idea", note: "More dark modes"))
    #expect(json["note"] as? String == "More dark modes")
    #expect(json["item_id"] == nil)
  }

  @Test func aReasonFromAnotherTargetIsRefused() {
    let reporter = ReaderReporter(api: APIClient(seen: nil))
    #expect(reporter.request(ReaderReport(target: .link, reason: "wrong_fact", itemID: "abc")) == nil)
    #expect(reporter.request(ReaderReport(target: .explain, reason: "wrong", itemID: "abc")) != nil)
  }
}
