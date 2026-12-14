import Foundation
import Testing

@testable import AIDRKit

struct SummaryLengthTests {
  private func root() throws -> [String: Any] {
    try #require(try JSONSerialization.jsonObject(with: Fixtures.data("summary-length-cases")) as? [String: Any])
  }

  private func versions(_ raw: [String: Any]) -> SummaryVersions {
    func text(_ key: String) -> String? { raw[key] as? String }
    return SummaryVersions(veryShort: text("very_short"), short: text("short"), medium: text("medium"))
  }

  @Test func theSharedPickCasesHoldOnTheIPhone() throws {
    let cases = try #require(try root()["pick"] as? [[String: Any]])
    #expect(cases.count >= 7, "the shared fixture is read, not an empty list")
    for entry in cases {
      let name = entry["name"] as? String ?? "?"
      let wantedRaw = try #require(entry["wanted"] as? String)
      let wanted = try #require(ReaderSummaryLength(rawValue: wantedRaw))
      let picked = StoryDetail.pickSummary(versions(try #require(entry["versions"] as? [String: Any])), wanted: wanted)
      if let expect = entry["expect"] as? [String: Any] {
        #expect(picked?.text == expect["text"] as? String, "\(name)")
        #expect(picked?.length.rawValue == expect["length"] as? String, "\(name)")
      } else {
        #expect(picked == nil, "\(name)")
      }
    }
  }

  @Test func theSharedParseCasesHoldForTheSavedPreference() throws {
    let cases = try #require(try root()["parse"] as? [[String: Any]])
    #expect(cases.count >= 6)
    for entry in cases {
      let input = entry["input"] ?? NSNull()
      let data = try JSONSerialization.data(withJSONObject: ["summaryLength": input])
      let prefs = try JSONDecoder().decode(ReaderPrefs.self, from: data)
      #expect(prefs.summaryLength.rawValue == entry["expect"] as? String, "\(input)")
    }
  }

  @Test func theChoiceStartsOnShortAndRoundTrips() throws {
    #expect(ReaderPrefs().summaryLength == .short)
    var prefs = ReaderPrefs()
    prefs.summaryLength = .veryShort
    let json = try JSONEncoder().encode(prefs)
    #expect(String(decoding: json, as: UTF8.self).contains("\"summaryLength\":\"very_short\""), "the web id is the raw value")
    #expect(try JSONDecoder().decode(ReaderPrefs.self, from: json).summaryLength == .veryShort)
  }

  private func item(_ extra: String) throws -> Item {
    let json = #"{"id":"a","summary":"Short en.","summary_vi":"Ngan vi.",\#(extra)}"#
    return try APIClient.decode(Item.self, from: Data(json.utf8))
  }

  @Test func theFeedFieldsReachTheItemAndPickInTheReadersLanguage() throws {
    let story = try item(
      #""summary_very_short":"VS en","summary_very_short_vi":"VS vi","summary_medium":"M en\n\nSecond","summary_medium_vi":null,"summary_lengths_v":3"#)
    #expect(story.summaryLengthsV == 3)
    #expect(StoryDetail.summary(story, lang: .en, length: .veryShort) == ["VS en"])
    #expect(StoryDetail.summary(story, lang: .vi, length: .veryShort) == ["VS vi"])
    #expect(StoryDetail.summary(story, lang: .en, length: .medium) == ["M en", "Second"])
    #expect(StoryDetail.summary(story, lang: .vi, length: .medium) == ["Ngan vi."], "VI never borrows the English medium")
    #expect(StoryDetail.summary(story, lang: .en, length: .short) == StoryDetail.summary(story, lang: .en))
  }

  @Test func anOlderServerWithNoVersionsKeepsShort() throws {
    let story = try item(#""title":"T""#)
    #expect(story.summaryLengthsV == nil)
    #expect(StoryDetail.summary(story, lang: .en, length: .medium) == ["Short en."])
    #expect(StoryDetail.summaryText(story, lang: .vi, length: .veryShort) == "Ngan vi.")
  }

  @Test func aBadVersionTypeNeverDropsTheStory() throws {
    let story = try item(#""summary_medium":7,"summary_lengths_v":"x""#)
    #expect(story.summaryMedium == nil)
    #expect(story.summaryLengthsV == nil)
    #expect(StoryDetail.summary(story, lang: .en, length: .medium) == ["Short en."])
  }
}
