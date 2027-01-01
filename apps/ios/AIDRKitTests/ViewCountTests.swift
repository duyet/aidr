@testable import AIDRKit
import Foundation
import Testing

struct ViewCountTests {
  @Test func oneAndAGroupedNumberStayInWords() {
    #expect(ViewCountFormat.full(1, lang: .en) == "1 view")
    #expect(ViewCountFormat.short(1, lang: .en) == "1 view")
    #expect(ViewCountFormat.full(1, lang: .vi) == "1 lượt xem")
    #expect(ViewCountFormat.full(1234, lang: .en) == "1,234 views")
    #expect(ViewCountFormat.full(1234, lang: .vi) == "1.234 lượt xem")
    #expect(ViewCountFormat.short(9999, lang: .en) == "9,999 views")
    #expect(ViewCountFormat.short(9999, lang: .vi) == "9.999 lượt xem")
  }

  @Test func tenThousandAndUpIsThousandsWithOneDecimal() {
    #expect(ViewCountFormat.short(10_000, lang: .en) == "10K")
    #expect(ViewCountFormat.short(10_000, lang: .vi) == "10 N")
    #expect(ViewCountFormat.short(12_300, lang: .en) == "12.3K")
    #expect(ViewCountFormat.short(12_300, lang: .vi) == "12,3 N")
    #expect(ViewCountFormat.short(12_000, lang: .vi) == "12 N")
    #expect(ViewCountFormat.full(12_300, lang: .en) == "12,300 views")
    #expect(ViewCountFormat.full(12_300, lang: .vi) == "12.300 lượt xem")
    #expect(ViewCountFormat.short(1_234_567, lang: .en) == "1,234.6K")
  }

  @Test func missingZeroAndABadValueShowNothing() throws {
    #expect(ViewCountFormat.full(0, lang: .en) == nil)
    #expect(ViewCountFormat.short(0, lang: .vi) == nil)
    #expect(ViewCountFormat.full(-3, lang: .en) == nil)
    let missing = try APIClient.decode(Item.self, from: Data(#"{"id":"a","title":"T"}"#.utf8))
    #expect(missing.views == nil)
    let zero = try APIClient.decode(Item.self, from: Data(#"{"id":"a","title":"T","views":0}"#.utf8))
    #expect(zero.views == 0)
    #expect(ViewCountFormat.full(zero.views ?? 0, lang: .en) == nil)
    let bad = try APIClient.decode(Item.self, from: Data(#"{"id":"a","title":"Kept","views":"no"}"#.utf8))
    #expect(bad.title == "Kept")
    #expect(bad.views == nil)
  }

  @Test func theRowAndTheStoryPageCarryTheFullPhrase() throws {
    let item = try APIClient.decode(
      Item.self, from: Data(#"{"id":"a","url":"https://example.com/x","title":"T","views":1234}"#.utf8))
    let row = TodayFormat.rowMetaParts(item, now: .now, lang: .en)
    #expect(row.viewText == "1,234 views")
    #expect(row.viewLabel == "1,234 views")
    #expect(row.text.contains("1,234 views"))
    #expect(StoryDetail.meta(item, lang: .vi).parts.contains("1.234 lượt xem"))
  }
}
