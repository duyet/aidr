import AIDRKit
import Foundation
import Testing

struct ArchiveMonthTests {
  private let json = #"""
    {"month":"2026-11","firstMonth":"2026-09","lastMonth":"2026-11","days":[
      {"date":"2026-11-27","count":54,"lead_id":"abc","title":"Claude blocks a preference","title_vi":"Claude chặn một tùy chọn","image_url":null,"tags":[],"runners":[],"categories":["Agents"]},
      {"date":"2026-11-28","count":38,"lead_id":"def","title":"Hugging Face models hid malware","title_vi":null,"image_url":"https://x.test/a.jpg","tags":["Hugging Face"],"runners":[{"title":"R","title_vi":null}],"categories":[]}
    ]}
    """#

  @Test func decodesTheCalendarEndpoint() throws {
    let month = try JSONDecoder().decode(ArchiveMonth.self, from: Data(json.utf8))
    #expect(month.month == "2026-11")
    #expect(month.days.map(\.count) == [54, 38])
    #expect(month.days.first?.leadId == "abc")
  }

  /// A month needs no per-day /api/story call: the lead's picture and tags are in it.
  @Test func carriesTheLeadPictureAndTagsSoNoStoryFetchIsNeeded() throws {
    let month = try JSONDecoder().decode(ArchiveMonth.self, from: Data(json.utf8))
    let summaries = month.summaries(lang: .en)
    #expect(summaries.map(\.leadImageUrl) == [nil, "https://x.test/a.jpg"])
    #expect(summaries.map(\.tags) == [[], ["Hugging Face"]])
  }

  @Test func aBadDayIsDroppedNotTheMonth() throws {
    let bad = #"{"month":"2026-11","days":[{"count":1},{"date":"2026-11-27","count":2,"title":"T","tags":["a",3]}]}"#
    let month = try JSONDecoder().decode(ArchiveMonth.self, from: Data(bad.utf8))
    #expect(month.days.map(\.date) == ["2026-11-27"])
    #expect(month.days[0].tags == ["a"])
  }

  @Test func vietnameseNeverFallsBackToTheEnglishHeadline() throws {
    let month = try JSONDecoder().decode(ArchiveMonth.self, from: Data(json.utf8))
    let vi = month.summaries(lang: .vi)
    #expect(vi.map(\.leadTitle) == ["Claude chặn một tùy chọn", nil])
    #expect(vi.map(\.count) == [54, 38], "the count still shows without a headline")
    #expect(month.summaries(lang: .en).map(\.leadTitle) == ["Claude blocks a preference", "Hugging Face models hid malware"])
  }
}
