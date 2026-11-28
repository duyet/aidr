import AIDRKit
import Foundation
import Testing

struct TodaySummaryCountTests {
  @Test func oneStoryIsNotPlural() {
    let now = Date()
    #expect(TodayFormat.summary(count: 1, updatedAt: nil, now: now, lang: .en) == "1 story")
    #expect(TodayFormat.summary(count: 1, updatedAt: nil, now: now, lang: .vi) == "1 tin")
    #expect(TodayFormat.summary(count: 0, updatedAt: nil, now: now, lang: .en) == "0 stories")
  }
}
