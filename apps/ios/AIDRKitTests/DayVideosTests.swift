import AIDRKit
import Foundation
import Testing

@testable import AIDR

/// The feed carries each day's video per language, and the Feed tab reads
/// today's from it instead of asking the day's Markdown page.
@MainActor
struct DayVideosTests {
  static let english = #"{"youtube_id":"AAAAAAAAAAA","short_id":"BBBBBBBBBBB","title":"English title"}"#

  static func feedJSON(videos: String?) -> Data {
    let field = videos.map { #","videos":\#($0)"# } ?? ""
    return Data(
      #"{"tldr":{"date":"2026-11-28","bullets_en":[],"bullets_vi":[]},"days":[{"date":"2026-11-28","items":[]\#(field)}]}"#
        .utf8)
  }

  static func day(videos: String?) throws -> Day {
    try #require(APIClient.decode(Feed.self, from: feedJSON(videos: videos)).days.first)
  }

  // MARK: Decoding

  @Test func aDayCarriesItsVideoPerLanguage() throws {
    let day = try Self.day(videos: #"{"en":\#(Self.english),"vi":null}"#)
    let video = try #require(day.video(in: .en))
    #expect(video.id == "BBBBBBBBBBB" && video.isShort, "a Short wins on a phone")
    #expect(video.title == "English title")
    #expect(video.date == "2026-11-28")
    #expect(day.video(in: .vi) == nil, "VI never borrows the English video")
  }

  @Test func theLongVideoIsUsedWhenThereIsNoShort() throws {
    let day = try Self.day(videos: #"{"en":null,"vi":{"youtube_id":"AAAAAAAAAAA","short_id":null,"title":null}}"#)
    let video = try #require(day.video(in: .vi))
    #expect(video.id == "AAAAAAAAAAA" && !video.isShort)
    #expect(video.title == nil)
    #expect(day.video(in: .en) == nil)
  }

  @Test func anIdThatIsNotAYoutubeIdIsNoVideo() throws {
    let day = try Self.day(videos: #"{"en":{"youtube_id":"bad id","short_id":"x","title":"t"},"vi":null}"#)
    #expect(day.video(in: .en) == nil)
    #expect(day.videos != nil, "the field was there; the day just has no usable video")
  }

  @Test func aFeedWithoutTheFieldLeavesItNil() throws {
    #expect(try Self.day(videos: nil).videos == nil)
    #expect(try Self.day(videos: nil).video(in: .en) == nil)
  }

  @Test func aFieldTheAppCannotReadCostsTheDayItsVideoNotTheDay() throws {
    let day = try Self.day(videos: #""junk""#)
    #expect(day.date == "2026-11-28")
    #expect(day.videos == nil)
  }

  // MARK: The Feed tab

  private func makeStore(
    _ lang: Lang, feed: Data, dayPage: String? = nil
  ) -> (BriefStore, StubServer) {
    let server = StubServer { request in
      if request.url?.path().hasPrefix("/date/") == true {
        return Reply(status: dayPage == nil ? 404 : 200, body: Data((dayPage ?? "").utf8))
      }
      return Reply(body: feed)
    }
    let directory = FileManager.default.temporaryDirectory.appending(path: "day-videos-" + UUID().uuidString)
    let content = ContentClient(api: server.client(), cache: ContentCache(directory: directory))
    let defaults = UserDefaults(suiteName: "day-videos-" + UUID().uuidString)!
    return (BriefStore(lang: lang, content: content, readDaysStore: BriefReadDaysStore(defaults: defaults), environment: [:]), server)
  }

  private func dayRequests(_ server: StubServer) -> Int {
    server.requests.filter { $0.url?.path().hasPrefix("/date/") == true }.count
  }

  @Test func todaysVideoComesWithTheFeedAndCostsNoDayRequest() async {
    let (store, server) = makeStore(.en, feed: Self.feedJSON(videos: #"{"en":\#(Self.english),"vi":null}"#))
    await store.refresh()
    #expect(store.video?.id == "BBBBBBBBBBB")
    #expect(dayRequests(server) == 0)
  }

  @Test func aLanguageWithNoVideoShowsNoneAndAsksNothingMore() async {
    let (store, server) = makeStore(.vi, feed: Self.feedJSON(videos: #"{"en":\#(Self.english),"vi":null}"#))
    await store.refresh()
    #expect(store.video == nil)
    #expect(dayRequests(server) == 0, "the feed already said VI has none")
  }

  @Test func aFeedWithoutTheFieldFallsBackToTheDayPage() async {
    let page = "## Video\n\nTitle\n\n- YouTube: https://www.youtube.com/watch?v=awZlqVfdbuc\n"
    let (store, server) = makeStore(.en, feed: Self.feedJSON(videos: nil), dayPage: page)
    await store.refresh()
    #expect(store.video?.id == "awZlqVfdbuc")
    #expect(store.video?.date == "2026-11-28")
    #expect(dayRequests(server) == 1)
  }
}
