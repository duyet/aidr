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
    #expect(snapshot.headlines(.news).first?.preview == nil)
    #expect(snapshot.headlines(.papers).isEmpty)
    #expect(snapshot.headlines(.models).isEmpty)
  }

  @Test func theLatestPostKeepsItsPreview() throws {
    let snapshot = WidgetSnapshot(news: [
      WidgetHeadline(id: "a", title: "Title", preview: "The short summary.", image: "https://aidr.today/api/thumb/a?u=x")
    ])
    let data = try #require(WidgetSnapshotFile.encode(snapshot))
    let row = WidgetSnapshotFile.decode(data)?.news.first
    #expect(row?.preview == "The short summary.")
    #expect(row?.image == "https://aidr.today/api/thumb/a?u=x")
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

  @Test func newsPreviewIsTheShortSummaryInThatLanguage() throws {
    let feed = try decoded(Feed.self, """
    {"days":[{"date":"2026-12-19","items":[
      {"id":"aaaa1111","title":"English one","titleVi":"Việt một","summaryVeryShort":"A short English line.","summaryVeryShortVi":"Một dòng tiếng Việt."},
      {"id":"bbbb2222","title":"English only","summaryVeryShort":"English only"}
    ]}]}
    """)
    let en = WidgetHeadlines.news(feed, lang: .en)
    #expect(en.map(\.preview) == ["A short English line.", nil])
    #expect(WidgetHeadlines.news(feed, lang: .vi).map(\.preview) == ["Một dòng tiếng Việt."])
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

  @Test func aNewsPictureUsesTheThumbProxy() throws {
    let feed = try decoded(Feed.self, """
    {"days":[{"date":"2026-12-19","items":[
      {"id":"aaaa1111","title":"With a picture","imageUrl":"https://cdn.example/a.jpg"},
      {"id":"bbbb2222","title":"No picture"}
    ]}]}
    """)
    let rows = WidgetHeadlines.news(feed, lang: .en)
    #expect(rows[0].image?.contains("/api/thumb/aaaa1111") == true)
    #expect(rows[0].image?.contains("u=") == true)
    #expect(rows[1].image == nil)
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

  @Test func aPaperPreviewIsTheFirstSentenceAndKeepsANumberWhole() throws {
    let page = try decoded(PapersPage.self, """
    {"papers":[
      {"date":"2026-12-19","itemId":"today","title":"Today paper","authors":[],"paperUrl":"https://aidr.today/papers/2026-12-19","abstract":"The model gains 2.4 points. The rest of the abstract follows."}
    ]}
    """)
    let epoch = try #require(ArchiveCalendar.epochDay("2026-12-19"))
    let now = Date(timeIntervalSince1970: TimeInterval(epoch) * 86_400)
    #expect(WidgetHeadlines.papers(page, lang: .en, now: now).first?.preview == "The model gains 2.4 points.")
  }

  @Test func aPaperPictureIsTheServerThumb() throws {
    let page = try decoded(PapersPage.self, """
    {"papers":[
      {"date":"2026-12-19","itemId":"today","title":"Today paper","authors":[],"paperUrl":"https://aidr.today/papers/2026-12-19","thumbnailUrl":"https://aidr.today/api/paper-thumb/today"},
      {"date":"2026-12-18","itemId":"older","title":"Older","authors":[],"paperUrl":"https://aidr.today/papers/2026-12-18","thumbnailUrl":"https://arxiv.org/abs/1"}
    ]}
    """)
    let epoch = try #require(ArchiveCalendar.epochDay("2026-12-19"))
    let now = Date(timeIntervalSince1970: TimeInterval(epoch) * 86_400)
    let rows = WidgetHeadlines.papers(page, lang: .en, now: now)
    #expect(rows.first?.image == "https://aidr.today/api/paper-thumb/today")
    #expect(rows.last?.image == nil)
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

  @Test func aModelPreviewUsesTheListingSummary() throws {
    let page = try decoded(ModelReleasesPage.self, """
    {"releases":[{"id":"id-0","family":"Family 0","org":"Org","date":"2026-12-19","kind":"api","models":[
      {"key":"k","name":"Family 0","description":"A reasoning model for long work."}
    ]}]}
    """)
    #expect(WidgetHeadlines.models(page).first?.preview == "A reasoning model for long work.")
    #expect(WidgetHeadlines.models(page).first?.image == nil)
  }

  @Test func theWindowWrapsAndKeepsTheAskedCount() {
    let items = (0..<4).map { WidgetHeadline(id: "\($0)", title: "T\($0)") }
    #expect(WidgetWindow.slice(items, index: 3, count: 3).map(\.id) == ["3", "0", "1"])
    #expect(WidgetWindow.slice(items, index: -1, count: 6).count == 4)
    #expect(WidgetWindow.slice([], index: 2, count: 3).isEmpty)
  }

  /// A 1280 px picture is about 4 MB decoded, and the extension has a small memory limit.
  @Test func onlyTheDrawnPicturesLoadAndOnlyThePlateIsLarge() {
    let items = (0..<6).map { WidgetHeadline(id: "\($0)", title: "T\($0)") }
    func plan(_ layout: WidgetPicturePlan.Layout, rows: Int = 6) -> [String] {
      WidgetPicturePlan.requests(items, layout: layout, rows: rows).map { "\($0.headline.id)@\($0.maxPixel)" }
    }
    #expect(plan(.photo) == ["0@1280"])
    #expect(plan(.stack) == ["0@1280", "1@360"])
    #expect(plan(.rows, rows: 2) == ["0@360", "1@360"])
    #expect(plan(.rows).count == 6)
    #expect(WidgetPicturePlan.requests([], layout: .stack, rows: 6).isEmpty)
  }

  @Test func nextStoryWrapsPerTimeline() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    #expect(WidgetPageFile.advance(.news, count: 3, in: directory) == 1)
    #expect(WidgetPageFile.index(.news, in: directory) == 1)
    #expect(WidgetPageFile.index(.papers, in: directory) == 0)
    #expect(WidgetPageFile.advance(.news, count: 3, in: directory) == 2)
    #expect(WidgetPageFile.advance(.news, count: 3, in: directory) == 0)
  }

  @Test func aPictureFileNameDropsPathCharacters() {
    #expect(WidgetPictureFile.fileName(for: "ab/cd") == "ab-cd.jpg")
    #expect(WidgetPictureFile.fileName(for: "") == "item.jpg")
  }

  @Test func aModelPictureUsesTheAnnouncement() throws {
    let page = try decoded(ModelReleasesPage.self, """
    {"releases":[{"id":"id-0","family":"Family 0","org":"Org","date":"2026-12-19","kind":"api","models":[
      {"key":"k","name":"Family 0","announcementUrl":"https://lab.example/post","announcementImageUrl":"https://lab.example/og.jpg"}
    ]}]}
    """)
    #expect(WidgetHeadlines.models(page).first?.image == "https://lab.example/og.jpg")
  }

  private func decoded<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }
}
