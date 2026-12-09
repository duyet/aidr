import AIDRKit
import Foundation
import Testing

struct SearchInsightsTests {
  private func item(_ id: String, tags: [String]) throws -> Item {
    try TodaySearchTests.item(id, title: "Story \(id)", tags: tags)
  }

  private func feed(_ days: [[Item]]) throws -> Feed {
    let json: [String: Any] = [
      "days": days.enumerated().map { index, items -> [String: Any] in
        ["date": "2026-12-0\(9 - index)", "items": items.map { ["id": $0.id, "url": $0.url, "title": $0.title, "tags": $0.tags] as [String: Any] }]
      }
    ]
    return try APIClient.decode(Feed.self, from: JSONSerialization.data(withJSONObject: json))
  }

  @Test func countsSplitTheNewestDayFromTheWholeSpan() throws {
    let a = try item("a", tags: []), b = try item("b", tags: []), c = try item("c", tags: []), d = try item("d", tags: [])
    let feed = try feed([[a, b], [c], [d]])
    let counts = SearchInsights.counts(results: [a, c, d], feed: feed)
    #expect(counts == SearchInsights.Counts(today: 1, total: 3, days: 3))
    #expect(SearchInsights.countLine(counts, lang: .en) == "1 story today · 3 in 3 days")
    #expect(SearchInsights.countLine(counts, lang: .vi) == "1 tin hôm nay · 3 trong 3 ngày")
  }

  @Test func theLineDropsTheTodayPartWhenNothingIsFromToday() {
    let none = SearchInsights.Counts(today: 0, total: 23, days: 3)
    #expect(SearchInsights.countLine(none, lang: .en) == "23 stories in 3 days")
    let all = SearchInsights.Counts(today: 4, total: 4, days: 1)
    #expect(SearchInsights.countLine(all, lang: .en) == "4 stories today")
  }

  @Test func relatedTagsAreTheBusiestOnesWithoutTheQuery() throws {
    let results = [
      try item("1", tags: ["OpenAI", "gpt-5", "Safety"]),
      try item("2", tags: ["openai", "gpt-5"]),
      try item("3", tags: ["gpt-5", "chips"]),
    ]
    #expect(SearchInsights.related(results: results, query: "#openai") == ["gpt-5", "chips", "Safety"])
    #expect(SearchInsights.related(results: results, query: "gpt-5", limit: 1) == ["OpenAI"])
  }
}
