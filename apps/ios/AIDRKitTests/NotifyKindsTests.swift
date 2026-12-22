import AIDRKit
import Foundation
import Testing
import UserNotifications

@MainActor
struct NotifyKindsTests {
  var now: Date { NotifyTests.date(6) }
  var seconds: Int { Int(now.timeIntervalSince1970) }

  func scheduler(_ center: FakeCenter, _ defaults: UserDefaults, at: Date? = nil) -> NotifyScheduler {
    NotifyTests().scheduler(center, now: at ?? now, defaults: defaults)
  }

  func enabled() -> UserDefaults { NotifyTests().enabledDefaults() }

  static func feed(items: [[String: Any]], posts: [[String: Any]]?) throws -> Feed {
    var object: [String: Any] = ["days": [["date": "2026-11-28", "items": items]]]
    if let posts { object["trending_posts"] = posts }
    return try APIClient.decode(Feed.self, from: JSONSerialization.data(withJSONObject: object))
  }

  static func post(_ id: String, _ lang: String, at postedAt: Int) -> [String: Any] {
    ["id": id, "lang": lang, "posted_at": postedAt]
  }

  static func story(_ id: String, vi: Bool = true) -> [String: Any] {
    NotifyTests.story(
      id, title: "Story \(id)", titleVi: vi ? "Tin \(id)" : nil, summary: "About **\(id)**.",
      summaryVi: vi ? "Về \(id)." : nil, image: "https://example.com/\(id).jpg")
  }

  static func week(_ week: String, provisional: Bool) -> Data {
    Data(
      #"{"week":"\#(week)","issue":8,"start_date":"2026-11-16","end_date":"2026-11-22","provisional":\#(provisional),"stories":[{"rank":2,"item_id":"second","title":"Second"},{"rank":1,"item_id":"lead","title":"Lead story","title_vi":"Tin dẫn đầu","image_url":"https://example.com/w.jpg"}]}"#
        .utf8)
  }

  // MARK: Decoding

  @Test func trendingPostsDecodeLossilyAndDefaultToEmpty() throws {
    let json = #"{"days":[],"trending_posts":[{"id":"a","lang":"en","posted_at":100},{"id":"b","lang":"vi","posted_at":200},{"id":"c","lang":"fr","posted_at":300},{"id":"d","lang":"en"}]}"#
    let feed = try APIClient.decode(Feed.self, from: Data(json.utf8))
    #expect(
      feed.trendingPosts == [TrendingPost(id: "a", lang: .en, postedAt: 100), TrendingPost(id: "b", lang: .vi, postedAt: 200)],
      "an unknown language or a missing time drops that post, not the feed")
    #expect(try APIClient.decode(Feed.self, from: Data(#"{"days":[]}"#.utf8)).trendingPosts.isEmpty)
    #expect(try APIClient.decode(Feed.self, from: Data(#"{"days":[],"trending_posts":null}"#.utf8)).trendingPosts.isEmpty)
    #expect(try Fixtures.feed().trendingPosts.isEmpty, "today's production feed has no trending_posts yet")
  }

  // MARK: Today's strip and badge

  @Test func theStripIsTheReadersLanguageNewestFirstAndCapped() throws {
    let feed = try Self.feed(
      items: ["a", "b", "c", "d", "e", "f", "g"].map { Self.story($0) } + [Self.story("h", vi: false)],
      posts: [
        Self.post("a", "en", at: 1), Self.post("b", "en", at: 3), Self.post("c", "vi", at: 5),
        Self.post("missing", "en", at: 9), Self.post("a", "en", at: 2), Self.post("d", "en", at: 10),
        Self.post("e", "en", at: 11), Self.post("f", "en", at: 12), Self.post("g", "en", at: 13),
        Self.post("h", "vi", at: 14),
      ])
    #expect(TrendingNow.stories(feed, lang: .en).map(\.id) == ["g", "f", "e", "d", "b"])
    #expect(TrendingNow.ids(feed, lang: .en) == Set(["a", "b", "d", "e", "f", "g", "missing"]))
    #expect(TrendingNow.stories(feed, lang: .vi).map(\.id) == ["c"], "h has no Vietnamese title and c is not EN's")
    #expect(TrendingNow.stories(try Fixtures.feed(), lang: .en).isEmpty, "no trending posts: the strip hides")
  }

  @Test func searchTrendingKeepsOnlyPostsSinceTheCutoff() throws {
    let feed = try Self.feed(
      items: ["a", "b", "c", "d"].map { Self.story($0) },
      posts: [
        Self.post("a", "en", at: 100), Self.post("b", "en", at: 200), Self.post("c", "en", at: 300),
        Self.post("d", "vi", at: 400),
      ])
    let since = Date(timeIntervalSince1970: 200)
    #expect(TrendingNow.stories(feed, lang: .en, since: since).map(\.id) == ["c", "b"])
    #expect(TrendingNow.stories(feed, lang: .vi, since: since).map(\.id) == ["d"])
    #expect(TrendingNow.stories(feed, lang: .en, since: Date(timeIntervalSince1970: 500)).isEmpty)
  }

  // MARK: Trending banner

  @Test func theFirstSnapshotIsSilentThenOneBannerForTheNewestPost() async throws {
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    let items = ["a", "b", "c"].map { Self.story($0) }
    await sut.noteTrending(feed: try Self.feed(items: items, posts: [Self.post("a", "en", at: seconds - 600)]), lang: .en)
    #expect(center.added.isEmpty, "the first refresh after install only remembers")
    #expect(defaults.stringArray(forKey: NotifyMemory.trendingKey(.en)) == ["a"])

    let later = try Self.feed(
      items: items,
      posts: [
        Self.post("a", "en", at: seconds - 600), Self.post("b", "en", at: seconds - 300),
        Self.post("c", "en", at: seconds - 60),
      ])
    await sut.noteTrending(feed: later, lang: .en)
    #expect(center.added.count == 1, "one banner a refresh, however many are new")
    let request = try #require(center.added.first)
    #expect(request.identifier == NotifyScheduler.trendingPrefix + "c")
    #expect(request.trigger == nil)
    #expect(request.content.title == "Trending · + 1 more")
    #expect(request.content.relevanceScore == NotifyContent.Relevance.trending)
    #expect(request.content.interruptionLevel == .active)
    #expect(request.content.subtitle == "Story c")
    #expect(request.content.body == "About c.")
    #expect(request.content.threadIdentifier == "aidr.trending")
    #expect(request.content.userInfo["storyId"] as? String == "c")
    #expect(request.content.attachments.count == 1)

    await sut.noteTrending(feed: later, lang: .en)
    #expect(center.added.count == 1, "a post is announced once")
  }

  @Test func trendingKeepsEachLanguageApart() async throws {
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    let items = [Self.story("x"), Self.story("y", vi: false), Self.story("z")]
    await sut.noteTrending(feed: try Self.feed(items: items, posts: nil), lang: .vi)
    #expect(defaults.stringArray(forKey: NotifyMemory.trendingKey(.vi)) == [], "primed with nothing trending")

    await sut.noteTrending(feed: try Self.feed(items: items, posts: [Self.post("x", "en", at: seconds - 60)]), lang: .vi)
    #expect(center.added.isEmpty, "an English channel post is not a Vietnamese reader's news")
    await sut.noteTrending(feed: try Self.feed(items: items, posts: [Self.post("y", "vi", at: seconds - 60)]), lang: .vi)
    #expect(center.added.isEmpty, "no Vietnamese title: VI never borrows the English one")

    await sut.noteTrending(feed: try Self.feed(items: items, posts: [Self.post("z", "vi", at: seconds - 60)]), lang: .vi)
    let request = try #require(center.added.first)
    #expect(center.added.count == 1)
    #expect(request.content.title == "Trending")
    #expect(request.content.subtitle == "Tin z")
    #expect(request.content.body == "Về z.")

    await sut.noteTrending(feed: try Self.feed(items: items, posts: [Self.post("x", "en", at: seconds - 60)]), lang: .en)
    #expect(center.added.count == 1, "English is primed on its own first refresh")
  }

  @Test func anOldTrendingPostIsRememberedNotAnnounced() async throws {
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    let items = [Self.story("old")]
    await sut.noteTrending(feed: try Self.feed(items: items, posts: []), lang: .en)
    let stale = seconds - Int(NotifyMemory.trendingWindow) - 60
    await sut.noteTrending(feed: try Self.feed(items: items, posts: [Self.post("old", "en", at: stale)]), lang: .en)
    #expect(center.added.isEmpty, "the first feed with trending posts holds two days of them")
    #expect(defaults.stringArray(forKey: NotifyMemory.trendingKey(.en)) == ["old"])
  }

  @Test func trendingHonorsItsSwitchTheMainSwitchAndThePermission() async throws {
    let items = [Self.story("a"), Self.story("b"), Self.story("c")]
    let fresh = { (id: String) in try Self.feed(items: items, posts: [Self.post(id, "en", at: self.seconds - 60)]) }
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    await sut.noteTrending(feed: try Self.feed(items: items, posts: []), lang: .en)

    defaults.set(false, forKey: SettingsKey.notifyTrending)
    await sut.noteTrending(feed: try fresh("a"), lang: .en)
    defaults.set(true, forKey: SettingsKey.notifyTrending)
    defaults.set(false, forKey: SettingsKey.notifyEnabled)
    await sut.noteTrending(feed: try fresh("b"), lang: .en)
    defaults.set(true, forKey: SettingsKey.notifyEnabled)
    center.status = .denied
    await sut.noteTrending(feed: try fresh("c"), lang: .en)
    #expect(center.added.isEmpty)
    #expect(Set(defaults.stringArray(forKey: NotifyMemory.trendingKey(.en)) ?? []) == ["a", "b", "c"], "turning it on later replays nothing")
  }

  @Test func aTrendingStoryTheServerPushesGetsNoLocalBanner() async throws {
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    let items = [Self.story("a")]
    await sut.noteTrending(feed: try Self.feed(items: items, posts: []), lang: .en)
    let fresh = try Self.feed(items: items, posts: [Self.post("a", "en", at: seconds - 60)])
    defaults.set("trending", forKey: SettingsKey.pushSending)
    await sut.noteTrending(feed: fresh, lang: .en)
    #expect(center.added.isEmpty)
    defaults.removeObject(forKey: SettingsKey.pushSending)
    await sut.noteTrending(feed: fresh, lang: .en)
    #expect(center.added.isEmpty, "it was remembered, so it is not announced late")
  }

  // MARK: Edition ready

  @Test func aNewEditionIsAnnouncedOncePerLanguage() async throws {
    let feed = try Fixtures.feed()  // edition 2026-11-28
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    await sut.noteEditionReady(feed: feed, lang: .vi)
    #expect(center.added.isEmpty, "install: the edition on screen is not news")
    #expect(defaults.string(forKey: NotifyMemory.editionKey(.vi)) == "2026-11-28")

    defaults.set("2026-11-27", forKey: NotifyMemory.editionKey(.vi))
    await sut.noteEditionReady(feed: feed, lang: .vi)
    let request = try #require(center.added.first)
    #expect(request.identifier == NotifyScheduler.editionReadyPrefix + "2026-11-28")
    #expect(request.trigger == nil)
    #expect(request.content.title == "AI;DR · Thứ Bảy 28/11")
    #expect(request.content.threadIdentifier == "aidr.edition.2026-11-28")
    #expect(request.content.relevanceScore == NotifyContent.Relevance.editionReady)
    #expect(request.content.interruptionLevel == .active)
    #expect(request.content.body == Digest.bullets(feed.tldr, lang: .vi).first?.text)

    await sut.noteEditionReady(feed: feed, lang: .vi)
    #expect(center.added.count == 1, "the same edition is not announced twice")
    await sut.noteEditionReady(feed: feed, lang: .en)
    #expect(center.added.count == 1, "English remembers its own editions; its first is silent")
  }

  @Test func aVietnameseDigestStillBeingWrittenIsAnnouncedWhenItLands() async throws {
    let english = #"{"text":"OpenAI ships a model","item_ids":["a"]}"#
    let pending = try APIClient.decode(
      Feed.self, from: Data(#"{"tldr":{"date":"2026-11-28","bullets_en":[\#(english)],"bullets_vi":[]},"days":[]}"#.utf8))
    let defaults = enabled()
    defaults.set("2026-11-27", forKey: NotifyMemory.editionKey(.vi))
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    await sut.noteEditionReady(feed: pending, lang: .vi)
    #expect(center.added.isEmpty)
    #expect(defaults.string(forKey: NotifyMemory.editionKey(.vi)) == "2026-11-27")
    await sut.noteEditionReady(feed: try Fixtures.feed(), lang: .vi)
    #expect(center.added.count == 1)
  }

  @Test func editionReadyFollowsTheDailySwitches() async throws {
    let feed = try Fixtures.feed()
    for key in [SettingsKey.notifyEditionReady, SettingsKey.notifyDaily] {
      let defaults = enabled()
      defaults.set("2026-11-27", forKey: NotifyMemory.editionKey(.en))
      defaults.set(false, forKey: key)
      let center = FakeCenter()
      await scheduler(center, defaults).noteEditionReady(feed: feed, lang: .en)
      #expect(center.added.isEmpty, "\(key) is off")
      #expect(defaults.string(forKey: NotifyMemory.editionKey(.en)) == "2026-11-28")
    }
  }

  @Test func theKindsDefaultToOnAndDailyOffStopsTheTimedRequests() async throws {
    let defaults = UserDefaults(suiteName: UUID().uuidString)!
    #expect(NotifyPrefs.daily(defaults) && NotifyPrefs.editionReady(defaults))
    #expect(NotifyPrefs.trending(defaults) && NotifyPrefs.weekly(defaults))
    defaults.set(false, forKey: SettingsKey.notifyDaily)
    #expect(!NotifyPrefs.editionReady(defaults), "when it's ready is part of the daily kind")

    let on = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, on)
    await sut.rescheduleIfEnabled(feed: try Fixtures.feed(), lang: .en)
    #expect(center.pending.count == 4)
    on.set(false, forKey: SettingsKey.notifyDaily)
    await sut.rescheduleIfEnabled(feed: try Fixtures.feed(), lang: .en)
    #expect(center.pending.isEmpty, "daily off removes the timed requests")
  }

  // MARK: Weekly

  @Test func lastWeeksEditionIsAnnouncedOnce() async throws {
    let edition = try APIClient.decode(ArchiveWeekEdition.self, from: Self.week("2026-W47", provisional: false))
    let defaults = enabled()
    let center = FakeCenter()
    let sut = scheduler(center, defaults)
    var asked: [String] = []

    await sut.noteWeekly(lang: .en) { week in
      asked.append(week)
      return edition
    }
    #expect(asked.isEmpty, "install remembers the closed week without a request")
    #expect(defaults.string(forKey: NotifyMemory.weeklyKey(.en)) == "2026-W47")

    defaults.set("2026-W46", forKey: NotifyMemory.weeklyKey(.en))
    await sut.noteWeekly(lang: .en) { week in
      asked.append(week)
      return edition
    }
    #expect(asked == ["2026-W47"])
    let request = try #require(center.added.first)
    #expect(request.identifier == NotifyScheduler.weeklyPrefix + "2026-W47")
    #expect(request.trigger == nil)
    #expect(request.content.title == "AI;DR Weekly · No. 8")
    #expect(request.content.subtitle.hasPrefix("Weekly edition ready"))
    #expect(request.content.body == "Lead story")
    #expect(request.content.threadIdentifier == "aidr.weekly")
    #expect(request.content.relevanceScore == NotifyContent.Relevance.weekly)
    #expect(request.content.interruptionLevel == .passive)
    #expect(request.content.userInfo["storyId"] as? String == "lead")

    await sut.noteWeekly(lang: .en) { week in
      asked.append(week)
      return edition
    }
    #expect(asked.count == 1, "an announced week is not asked for again")
    #expect(center.added.count == 1)

    let vi = enabled()
    vi.set("2026-W46", forKey: NotifyMemory.weeklyKey(.vi))
    let viCenter = FakeCenter()
    await scheduler(viCenter, vi).noteWeekly(lang: .vi) { _ in edition }
    #expect(viCenter.added.first?.content.title == "AI;DR Tuần · Số 8")
    #expect(viCenter.added.first?.content.body == "Tin dẫn đầu")
  }

  @Test func aWeekNotOutYetIsLookedForEverySixHours() async throws {
    let provisional = try APIClient.decode(ArchiveWeekEdition.self, from: Self.week("2026-W47", provisional: true))
    let defaults = enabled()
    defaults.set("2026-W46", forKey: NotifyMemory.weeklyKey(.en))
    let center = FakeCenter()
    var asked = 0

    await scheduler(center, defaults).noteWeekly(lang: .en) { _ in
      asked += 1
      return nil
    }
    await scheduler(center, defaults, at: now.addingTimeInterval(60 * 60)).noteWeekly(lang: .en) { _ in
      asked += 1
      return nil
    }
    #expect(asked == 1, "a refresh an hour later does not ask again")
    await scheduler(center, defaults, at: now.addingTimeInterval(NotifyMemory.weeklyInterval + 60)).noteWeekly(lang: .en) { _ in
      asked += 1
      return provisional
    }
    #expect(asked == 2)
    #expect(center.added.isEmpty, "a provisional ranking is not the issue")
    #expect(defaults.string(forKey: NotifyMemory.weeklyKey(.en)) == "2026-W46")
  }

  @Test func weeklyOffPassesTheWeekOverWithoutARequest() async throws {
    let defaults = enabled()
    defaults.set("2026-W46", forKey: NotifyMemory.weeklyKey(.en))
    defaults.set(false, forKey: SettingsKey.notifyWeekly)
    let center = FakeCenter()
    var asked = 0
    await scheduler(center, defaults).noteWeekly(lang: .en) { _ in
      asked += 1
      return nil
    }
    #expect(asked == 0)
    #expect(center.added.isEmpty)
    #expect(defaults.string(forKey: NotifyMemory.weeklyKey(.en)) == "2026-W47", "turning it on later does not announce an old issue")
  }
}
