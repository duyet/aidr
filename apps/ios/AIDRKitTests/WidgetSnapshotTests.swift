import AIDRKit
import Foundation
import Testing

struct WidgetSnapshotTests {
  @Test func replacingOneTimelineKeepsTheOthers() {
    let next = WidgetSnapshot(news: [WidgetHeadline(id: "n", title: "News")])
      .replacing(.models, with: [WidgetHeadline(id: "m", title: "Model")])
    #expect(next.headlines(.news).map(\.title) == ["News"])
    #expect(next.headlines(.models).map(\.title) == ["Model"])
    #expect(next.headlines(.papers).isEmpty)
  }

  @Test func aSnapshotKeepsSixTitles() {
    let items = (0..<8).map { WidgetHeadline(id: "\($0)", title: "T\($0)") }
    let kept = WidgetSnapshot().replacing(.news, with: items)
    #expect(kept.news.map(\.id) == ["0", "1", "2", "3", "4", "5"])
  }

  @Test func aMissingTimelineDecodesAsEmpty() throws {
    let raw = Data(#"{"news":[{"id":"a","title":"A"}]}"#.utf8)
    let snapshot = try #require(WidgetSnapshotFile.decode(raw))
    #expect(snapshot.headlines(.news).map(\.title) == ["A"])
    #expect(snapshot.headlines(.papers).isEmpty)
    #expect(snapshot.headlines(.models).isEmpty)
  }

  @Test func garbageIsNotASnapshot() {
    #expect(WidgetSnapshotFile.decode(Data("[]".utf8)) == nil)
  }

  @Test func theRoundTripKeepsTheTimeline() throws {
    let snapshot = WidgetSnapshot(papers: [WidgetHeadline(id: "p", title: "Paper")])
    let data = try #require(WidgetSnapshotFile.encode(snapshot))
    #expect(WidgetSnapshotFile.decode(data) == snapshot)
  }

  @Test func newsUsesTheBriefTitleInThatLanguage() throws {
    let feed = try decoded(Feed.self, """
    {"tldr":{"date":"2026-12-19","bulletsEn":[
      {"text":"Second bullet","itemIds":["bbbb2222"]},
      {"text":"First bullet","itemIds":["aaaa1111"]}
    ],"bulletsVi":[
      {"text":"Bản hai","itemIds":["bbbb2222"]},
      {"text":"Bản một","itemIds":["aaaa1111"]}
    ]},"days":[{"date":"2026-12-19","items":[
      {"id":"aaaa1111","title":"English one","titleVi":"Việt một"},
      {"id":"bbbb2222","title":"English two","titleVi":"Việt hai"}
    ]}]}
    """)
    #expect(WidgetHeadlines.news(feed, lang: .en).map(\.title) == ["English two", "English one"])
    #expect(WidgetHeadlines.news(feed, lang: .vi).map(\.title) == ["Việt hai", "Việt một"])
    #expect(WidgetHeadlines.news(feed, lang: .en).map(\.id) == ["bbbb2222", "aaaa1111"])
  }

  @Test func vietnameseNewsDoesNotBorrowAnEnglishTitle() throws {
    let feed = try decoded(Feed.self, """
    {"tldr":{"date":"2026-12-19","bulletsEn":[
      {"text":"English bullet","itemIds":["aaaa1111"]},
      {"text":"Another","itemIds":["bbbb2222"]}
    ],"bulletsVi":[
      {"text":"Bản tin một","itemIds":["aaaa1111"]},
      {"text":"Bản tin hai","itemIds":["bbbb2222"]}
    ]},"days":[{"date":"2026-12-19","items":[
      {"id":"aaaa1111","title":"English only"},
      {"id":"bbbb2222","title":"Also English","titleVi":"Có tiếng Việt"}
    ]}]}
    """)
    #expect(WidgetHeadlines.news(feed, lang: .vi).map(\.title) == ["Bản tin một", "Có tiếng Việt"])
  }

  @Test func newsWithoutABriefUsesStoryTitles() throws {
    let feed = try decoded(Feed.self, """
    {"days":[{"date":"2026-12-19","items":[
      {"id":"aaaa1111","title":"Only English","titleVi":"Chỉ tiếng Việt"}
    ]}]}
    """)
    #expect(WidgetHeadlines.news(feed, lang: .en).map(\.title) == ["Only English"])
    #expect(WidgetHeadlines.news(feed, lang: .vi).map(\.title) == ["Chỉ tiếng Việt"])
  }

  @Test func papersPutTodayFirstAndKeepTheLanguage() throws {
    let page = try decoded(PapersPage.self, """
    {"papers":[
      {"date":"2026-12-18","itemId":"older","title":"Older","authors":[],"paperUrl":"https://aidr.today/papers/2026-12-18"},
      {"date":"2026-12-19","itemId":"today","title":"Today paper","titleVi":"Bài hôm nay","authors":[],"paperUrl":"https://aidr.today/papers/2026-12-19"}
    ]}
    """)
    let epoch = try #require(ArchiveCalendar.epochDay("2026-12-19"))
    let now = Date(timeIntervalSince1970: TimeInterval(epoch) * 86_400)
    #expect(WidgetHeadlines.papers(page, lang: .en, now: now).map(\.title) == ["Today paper", "Older"])
    #expect(WidgetHeadlines.papers(page, lang: .vi, now: now).map(\.id) == ["today", "older"])
    #expect(WidgetHeadlines.papers(page, lang: .vi, now: now).map(\.title) == ["Bài hôm nay", "Older"])
  }

  @Test func modelsKeepTheFamilyNameAndStopAtSix() throws {
    let releases = (0..<7).map { index in
      #"{"id":"id-\#(index)","family":"Family \#(index)","org":"Org","date":"2026-12-19","kind":"api"}"#
    }.joined(separator: ",")
    let page = try decoded(ModelReleasesPage.self, #"{"releases":[\#(releases)]}"#)
    let headlines = WidgetHeadlines.models(page)
    #expect(headlines.count == 6)
    #expect(headlines.first?.title == "Family 0")
    #expect(headlines.last?.id == "id-5")
  }

  private func decoded<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }
}
