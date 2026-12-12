import AIDRKit
import Foundation
import Testing

/// The App Store fixture (`-AIDR_FIXTURE appstore`, screenshots.md): every
/// route a screen reads decodes with the app's own decoders, in both
/// languages, with today's dates, and the listing names no real company,
/// product or person.
struct AppStoreFixtureTests {
  /// 2026-12-02 10:00 in the audience zone.
  static let now = Date(timeIntervalSince1970: 1_796_180_400)

  static func fixture() throws -> AppStoreFixture {
    let url = try #require(Bundle.main.url(forResource: "appstore", withExtension: "json"), "appstore.json is not in the app bundle")
    return try AppStoreFixture(data: Data(contentsOf: url))
  }

  static func get(_ fixture: AppStoreFixture, _ path: String) throws -> AppStoreFixture.Reply {
    try fixture.reply(to: #require(URL(string: "https://fixture.invalid/\(path)")), now: now)
  }

  static func feed(_ fixture: AppStoreFixture) throws -> Feed {
    try APIClient.decode(Feed.self, from: get(fixture, "api/feed?days=3&lang=en").body)
  }

  @Test func feedIsTodaysEditionInBothLanguages() throws {
    let feed = try Self.feed(Self.fixture())
    let tldr = try #require(feed.tldr)
    #expect(tldr.date == ArchiveCalendar.today(Self.now))
    #expect(feed.days.map(\.date) == [tldr.date])
    let items = feed.days.flatMap(\.items)
    #expect((10...12).contains(items.count))
    for item in items {
      #expect(item.title(in: .en) != nil && item.title(in: .vi) != nil, "\(item.id) needs both titles")
      #expect(item.summary?.isEmpty == false && item.summaryVi?.isEmpty == false, "\(item.id) needs both summaries")
      #expect(Topic.isKnownCategory(item.category), "\(item.id) category")
      #expect(!item.sources.isEmpty)
      #expect((item.publishedDate ?? .distantPast) < Self.now)
    }
    #expect(tldr.bulletsEn.count >= 5 && tldr.bulletsEn.count == tldr.bulletsVi.count)
    let ids = Set(items.map(\.id))
    for bullet in tldr.bulletsEn + tldr.bulletsVi {
      #expect(bullet.itemIds.allSatisfy(ids.contains), "a bullet cites a story the feed lacks")
    }
    #expect(Set(feed.categories.map(\.name)).count >= 8, "the topic chips need several categories")
  }

  @Test func theFeedNamesTrendingStoriesOnlyWhenAsked() throws {
    let url = try #require(Bundle.main.url(forResource: "appstore", withExtension: "json"))
    let data = try Data(contentsOf: url)
    let plain = try Self.feed(AppStoreFixture(data: data))
    #expect(plain.trendingPosts.isEmpty, "the screenshots show no Trending strip")

    let trending = try Self.feed(AppStoreFixture(data: data, trending: true))
    for lang in [Lang.en, .vi] {
      let strip = TrendingNow.stories(trending, lang: lang)
      #expect(strip.count == 3, "\(lang) strip")
      let firstThree = Set(trending.days.flatMap(\.items).prefix(3).map(\.id))
      #expect(Set(strip.map(\.id)) == firstThree, "the strip is the first three stories")
    }
  }

  /// GalleryJourneyTests (`-aidr.ui.fixtureGallery YES`): digest row 3 pages
  /// through three drawn pictures and no video, row 2 through its picture and
  /// a video the bundled clip plays. Without the flag every story has only its
  /// picture, as the other journeys expect.
  @Test func theGalleryStoriesPageThroughPicturesAndAVideo() throws {
    let url = try #require(Bundle.main.url(forResource: "appstore", withExtension: "json"))
    let data = try Data(contentsOf: url)
    let plain = try Self.feed(AppStoreFixture(data: data)).days.flatMap(\.items)
    #expect(plain.allSatisfy { $0.media.isEmpty }, "media only with the gallery flag")

    let fixture = try AppStoreFixture(data: data, gallery: true)
    let feed = try Self.feed(fixture)
    let tldr = try #require(feed.tldr)
    let rows = tldr.bulletsEn.compactMap(\.itemIds.first)
    try #require(rows.count >= 3, "the gallery journeys open digest rows 1 to 3")
    let items = feed.days.flatMap(\.items)
    let pictures = try #require(items.first { $0.id == rows[2] }, "digest row 3")
    let pages = StoryDetail.media(pictures)
    #expect(pages.count == 3 && !pages.contains(where: \.isVideo), "row 3 is three pictures")
    let clipped = try #require(items.first { $0.id == rows[1] }, "digest row 2")
    let clipPages = StoryDetail.media(clipped)
    #expect(clipPages.count == 2 && clipPages.first?.isVideo == false && clipPages.last?.isVideo == true)
    #expect(StoryDetail.videos(clipped).count == 1, "the video is a file the player can open")
    let first = try #require(items.first { $0.id == rows[0] }, "digest row 1")
    #expect(StoryDetail.media(first).count == 1, "row 1 has one picture")

    // Every page draws its own picture, from the app's own origin.
    var drawn = Set<Data>()
    for still in (pages + clipPages).compactMap(\.still) {
      #expect(still.host() == "aidr.today", "\(still)")
      let reply = fixture.reply(to: still, now: Self.now)
      #expect(reply.status == 200 && reply.contentType == "image/png", "\(still)")
      let picture = try #require(ImagePipeline.decode(reply.body, maxPixel: 288), "\(still) is not an image")
      #expect(!picture.isBlank, "\(still) would show the gray placeholder")
      drawn.insert(reply.body)
    }
    #expect(drawn.count == 5, "paging shows a different picture each time")

    // The system player loads past the fixture: the clip ships in the Debug app.
    #expect(Bundle.main.url(forResource: "gallery-clip", withExtension: "mp4") != nil, "the clip is not in the app bundle")
    let video = try #require(StoryDetail.videos(clipped).first)
    #expect(video.url.host() == "aidr.today")
    #expect(AppStoreFixture.localVideo(for: video.url) == nil, "outside the fixture a video plays its own file")
  }

  @Test func everyStoryOpensByItsShortId() throws {
    let fixture = try Self.fixture()
    for item in try Self.feed(fixture).days.flatMap(\.items) {
      let reply = try Self.get(fixture, "api/story/\(item.id.prefix(8))?lang=en")
      #expect(reply.status == 200)
      #expect(try APIClient.decode(Item.self, from: reply.body) == item)
    }
  }

  @Test func whatTheFixtureLacksIsNotFound() throws {
    let fixture = try Self.fixture()
    for path in ["date/2999-01-01.md?lang=en", "api/public?lang=en", "api/story/00000000", "api/thumb/00000000?u=x", "favicon.ico"] {
      #expect(try Self.get(fixture, path).status == 404, "\(path)")
    }
  }

  /// The calendar shot shows the previous month, so every day of it has an edition.
  @Test func previousMonthHasAnEditionEveryDay() throws {
    let fixture = try Self.fixture()
    let month = try #require(ArchiveCalendar.shiftMonth(ArchiveCalendar.month(of: ArchiveCalendar.today(Self.now)), -1))
    let reply = try Self.get(fixture, "api/calendar?month=\(month)")
    let decoded = try JSONDecoder().decode(ArchiveMonth.self, from: reply.body)
    #expect(decoded.days.map(\.date) == ArchiveCalendar.monthDates(month))
    #expect(decoded.summaries(lang: .vi).allSatisfy { $0.leadTitle != nil && $0.count > 0 })
    #expect(Set(decoded.days.map(\.count)).count > 5, "the heat map needs a spread of counts")
  }

  /// The calendar shot selects a day: its highlights must render, not "no edition".
  @Test func everyCalendarDayHasATwinWithTheCountedStories() throws {
    let fixture = try Self.fixture()
    let month = try #require(ArchiveCalendar.shiftMonth(ArchiveCalendar.month(of: ArchiveCalendar.today(Self.now)), -1))
    let summaries = try JSONDecoder().decode(ArchiveMonth.self, from: Self.get(fixture, "api/calendar?month=\(month)").body)
      .summaries(lang: .en)
    for lang in [Lang.en, .vi] {
      for summary in summaries {
        let reply = try Self.get(fixture, "date/\(summary.date).md?lang=\(lang.rawValue)")
        #expect(reply.status == 200 && reply.contentType == "text/markdown")
        let day = ArchiveDay.parse(markdown: String(decoding: reply.body, as: UTF8.self), date: summary.date, lang: lang)
        #expect(day.total == summary.count, "\(summary.date) \(lang) count")
        #expect(day.lead?.storyId == summary.leadId.map { String($0.prefix(8)) }, "\(summary.date) \(lang) lead")
        #expect(!ArchiveHighlights.pick(day).isEmpty, "\(summary.date) \(lang) highlights")
        #expect(day.digest.count >= 2, "\(summary.date) \(lang) digest")
      }
    }
  }

  /// The screenshots are taken at 9:41; no story may read as later that day.
  /// The story page prints its clock in StoryDetail's zone, so the check
  /// formats with it, at runs before and after 9:30 there and on either side
  /// of midnight UTC (the runner's zone).
  @Test(arguments: [
    1_796_180_400,  // 2026-12-02 10:00 in the audience zone (03:00 UTC)
    1_796_169_600,  // 07:00 there, before the fixture's morning
    1_796_216_400,  // 20:00 there (13:00 UTC), the hour a CI run printed 14:54
    1_796_169_600 - 6 * 3600,  // 01:00 there (18:00 UTC the day before)
  ])
  func storiesArePublishedBeforeTheScreenshotClock(epoch: Int) throws {
    let now = Date(timeIntervalSince1970: TimeInterval(epoch))
    let url = try #require(URL(string: "https://fixture.invalid/api/feed"))
    let body = try Self.fixture().reply(to: url, now: now).body
    let items = try APIClient.decode(Feed.self, from: body).days.flatMap(\.items)
    #expect(!items.isEmpty)
    for item in items {
      let published = try #require(item.publishedDate)
      #expect(published < now, "\(item.id) is published after the run")
      let clock = StoryDetail.clock(published, hour24: true)
      #expect(clock < "09:41", "\(item.id) reads \(clock) under a 9:41 status bar")
    }
  }

  @Test func weekHasRankedStoriesInBothLanguages() throws {
    let fixture = try Self.fixture()
    let week = try #require(ArchiveCalendar.isoWeek(ofDate: ArchiveCalendar.today(Self.now)))
    let edition = try APIClient.decode(ArchiveWeekEdition.self, from: Self.get(fixture, "api/week/\(week)").body)
    #expect(edition.isProvisional)
    #expect(edition.stories(in: .en).count == 10 && edition.stories(in: .vi).count == 10)
    #expect(edition.intro(in: .vi) != nil)
  }

  /// Weeks cards show pictures whole: the hero's lead is drawn 16:10 and
  /// every other week picture 4:3, the shapes of their frames, so no card
  /// shows bands beside its picture (store shot 05).
  @Test func weekPicturesHaveTheShapeOfTheirCards() throws {
    let fixture = try Self.fixture()
    let weeks = ArchiveCalendar.weeks(today: ArchiveCalendar.today(Self.now))
    for (weekIndex, week) in weeks.prefix(3).enumerated() {
      let edition = try APIClient.decode(ArchiveWeekEdition.self, from: Self.get(fixture, "api/week/\(week)").body)
      for (index, story) in edition.stories(in: .en).prefix(3).enumerated() {
        let url = try #require(story.imageUrl.flatMap { URL(string: $0) })
        let picture = try #require(ImagePipeline.decode(fixture.reply(to: url, now: Self.now).body, maxPixel: 1600))
        let want: CGFloat = weekIndex == 0 && index == 0 ? 16.0 / 10.0 : 4.0 / 3.0
        #expect(abs(picture.aspect - want) < 0.01, "\(week) rank \(index + 1) is \(picture.aspect), want \(want)")
      }
    }
  }

  /// Rows ask through /api/thumb, the story and brief pages by the picture's own URL.
  @Test func picturesAreDrawnTilesForBothShapes() throws {
    let fixture = try Self.fixture()
    for item in try Self.feed(fixture).days.flatMap(\.items) {
      let direct = try #require(item.imageUrl.flatMap { URL(string: $0) })
      #expect(direct.host() == "aidr.today")
      let thumb = try #require(ThumbURL.url(base: AppStoreFixture.base, itemId: item.id, image: item.imageUrl))
      for url in [direct, thumb] {
        let reply = fixture.reply(to: url, now: Self.now)
        #expect(reply.status == 200 && reply.contentType == "image/png")
        let picture = try #require(ImagePipeline.decode(reply.body, maxPixel: 288), "\(url) is not an image")
        #expect(!picture.isBlank, "\(url) would show the gray placeholder")
      }
    }
  }

  /// The story page credits the publisher three times ("Image:", "From", the
  /// sources), and the calendar cards name it: the app must not credit itself.
  @Test func storiesCreditAPublisherThatIsNotTheApp() throws {
    let fixture = try Self.fixture()
    for item in try Self.feed(fixture).days.flatMap(\.items) {
      #expect(StoryDetail.publisherHost(StoryDetail.safeURL(item.url)) == "labwire.news", "\(item.id) publisher")
      #expect(item.sources.allSatisfy { !($0.url ?? "").contains("aidr.today") }, "\(item.id) sources")
    }
    let month = try #require(ArchiveCalendar.shiftMonth(ArchiveCalendar.month(of: ArchiveCalendar.today(Self.now)), -1))
    let date = try #require(ArchiveCalendar.monthDates(month).last)
    let reply = try Self.get(fixture, "date/\(date).md?lang=en")
    let day = ArchiveDay.parse(markdown: String(decoding: reply.body, as: UTF8.self), date: date, lang: .en)
    #expect(!day.stories.isEmpty && day.stories.allSatisfy { $0.host == "labwire.news" }, "the day's cards name the publisher")
  }

  /// Story 1 is the share card in shot 04 (four summary lines) and the first
  /// digest row in shot 02 (three lines on a 6.3 inch phone). Longer copy ends in "…".
  @Test func theFirstStoryFitsItsCards() throws {
    let feed = try Self.feed(Self.fixture())
    let first = try #require(feed.days.first?.items.first)
    for summary in [first.summary, first.summaryVi] {
      #expect((summary?.count ?? 0) <= 130, "story 1 summary is \(summary?.count ?? 0) characters")
    }
    let tldr = try #require(feed.tldr)
    for bullet in [tldr.bulletsEn.first, tldr.bulletsVi.first] {
      #expect((bullet?.text.count ?? 0) <= 105, "the first digest line is \(bullet?.text.count ?? 0) characters")
    }
  }

  /// The paper screen and the Today card: today's pick, an earlier one whose
  /// Vietnamese explainer is not written yet, and a gap day. Each opens its story.
  @Test func papersLeadWithTodaysPickAndOneIsNotReadyInVietnamese() throws {
    let fixture = try Self.fixture()
    let page = try APIClient.decode(PapersPage.self, from: Self.get(fixture, "api/papers?limit=30").body)
    let today = ArchiveCalendar.today(Self.now)
    #expect(page.today(Self.now)?.date == today)
    #expect(page.papers.map(\.date) == [0, 1, 3].compactMap { ArchiveCalendar.addDays(today, -$0) })
    #expect(page.papers.allSatisfy { $0.explainer(.en) != nil })
    #expect(page.papers.filter { $0.explainer(.vi) == nil }.count == 1, "the VI not-ready state has a paper")
    #expect(page.papers.contains { $0.authors.isEmpty }, "a paper with no authors draws no author line")
    for paper in page.papers {
      #expect(try Self.get(fixture, "api/story/\(paper.itemId.prefix(8))?lang=en").status == 200, "\(paper.date) story")
      #expect(paper.paperURL?.host() == "labwire.news")
    }
    let first = try APIClient.decode(PapersPage.self, from: Self.get(fixture, "api/papers?limit=1").body)
    #expect(first.papers.count == 1)
  }

  /// The model releases screen: two days, both kinds, a release with no story,
  /// and story titles in the asked language only.
  @Test func modelReleasesSpanTwoDaysAndLinkStoriesInEachLanguage() throws {
    let fixture = try Self.fixture()
    for lang in [Lang.en, .vi] {
      let page = try APIClient.decode(ModelReleasesPage.self, from: Self.get(fixture, "api/models?lang=\(lang.rawValue)").body)
      #expect(page.byDay.count == 2)
      #expect(page.byDay.first?.date == ArchiveCalendar.today(Self.now))
      #expect(Set(page.releases.map(\.kind)) == [.openWeight, .api])
      #expect(page.releases.contains { $0.story == nil })
      // The release screen and Compare have every case to show: several stories, a model with
      // benchmarks, one that shares a benchmark with it, and one whose card states none.
      #expect(page.releases.contains { $0.stories.count > 1 })
      let tested = page.releases.flatMap(\.models).filter { !$0.benchmarks.isEmpty }
      #expect(tested.count >= 2)
      #expect(Set(tested.flatMap { $0.benchmarks.map(\.id) }).count < tested.flatMap(\.benchmarks).count)
      #expect(page.releases.contains { $0.models.allSatisfy { $0.benchmarks.isEmpty } })
      #expect(page.releases.allSatisfy { $0.models.allSatisfy { $0.weightsURL != nil || $0.apiURL != nil } })
      for release in page.releases {
        guard let story = release.story else { continue }
        #expect(story.title(in: lang) != nil, "\(release.id) \(lang) title")
        #expect(try Self.get(fixture, "api/story/\(story.id.prefix(8))?lang=en").status == 200)
      }
    }
  }

  /// Guideline 5.2.1: no third-party names in the listing. The highlight
  /// keyword list is the app's own list of company and product names.
  @Test func namesNoRealCompanyProductOrPerson() throws {
    let fixture = try Self.fixture()
    let month = try #require(ArchiveCalendar.shiftMonth(ArchiveCalendar.month(of: ArchiveCalendar.today(Self.now)), -1))
    let week = try #require(ArchiveCalendar.isoWeek(ofDate: ArchiveCalendar.today(Self.now)))
    let bodies = try [
      "api/feed", "api/calendar?month=\(month)", "api/week/\(week)", "api/papers?limit=30", "api/models?lang=en",
      "api/models?lang=vi",
    ].map { try Self.get(fixture, $0).body }
    let text = bodies.compactMap { String(data: $0, encoding: .utf8) }.joined(separator: "\n")
    let extra = [
      "Hugging", "Samsung", "Tesla", "Baidu", "Tencent", "IBM", "Intel", "AMD", "Qualcomm", "Adobe", "ByteDance",
      "TikTok", "Reddit", "YouTube", "Twitter", "LinkedIn", "Facebook", "Instagram", "ChatGPT", "Sora", "Midjourney",
      "Huawei", "Xiaomi", "Cohere", "Databricks",
    ]
    for name in Highlight.titleKeywords + extra {
      let pattern = "(?<![\\p{L}\\p{N}])\(NSRegularExpression.escapedPattern(for: name))(?![\\p{L}\\p{N}])"
      #expect(text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) == nil, "names \(name)")
    }
    let hosts = try NSRegularExpression(pattern: "https?:\\\\?/\\\\?/([^/\\\\\"?]+)")
    let found = Set(hosts.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap {
      Range($0.range(at: 1), in: text).map { String(text[$0]) }
    })
    #expect(!found.isEmpty)
    // aidr.today is the app's own permalink and picture origin; stories credit an invented publisher.
    #expect(found == ["aidr.today", "labwire.news"], "the listing shows no placeholder host: \(found)")
    #expect(!text.localizedCaseInsensitiveContains("example"), "the listing shows no placeholder name")
    let raw = try String(contentsOf: #require(Bundle.main.url(forResource: "appstore", withExtension: "json")), encoding: .utf8)
    #expect(!raw.localizedCaseInsensitiveContains("example."), "appstore.json names a placeholder host")
  }
}
