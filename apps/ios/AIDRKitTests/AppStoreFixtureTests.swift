import AIDRKit
import Foundation
import Testing

struct AppStoreFixtureTests {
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

    #expect(Bundle.main.url(forResource: "gallery-clip", withExtension: "mp4") != nil, "the clip is not in the app bundle")
    let video = try #require(StoryDetail.videos(clipped).first)
    #expect(video.url.host() == "aidr.today")
    #expect(AppStoreFixture.localVideo(for: video.url) == nil, "outside the fixture a video plays its own file")
  }

  @Test func aLeadStoryMovesToDigestRowOne() throws {
    let url = try #require(Bundle.main.url(forResource: "appstore", withExtension: "json"))
    let data = try Data(contentsOf: url)
    let plain = try #require(Self.feed(AppStoreFixture(data: data, gallery: true)).tldr).bulletsEn.compactMap(\.itemIds.first)
    let pictures = try #require(plain.count >= 3 ? plain[2] : nil, "digest row 3")

    let led = try Self.feed(AppStoreFixture(data: data, gallery: true, lead: pictures))
    let rows = try #require(led.tldr).bulletsEn.compactMap(\.itemIds.first)
    #expect(rows.first == pictures, "the lead story is digest row 1")
    #expect(Array(rows.dropFirst()) == plain.filter { $0 != pictures }, "the others keep their order")
    let lead = try #require(led.days.flatMap(\.items).first { $0.id == pictures })
    #expect(StoryDetail.media(lead).count == 3, "the lead is a gallery of three pictures")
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

  @Test func previousMonthHasAnEditionEveryDay() throws {
    let fixture = try Self.fixture()
    let month = try #require(ArchiveCalendar.shiftMonth(ArchiveCalendar.month(of: ArchiveCalendar.today(Self.now)), -1))
    let reply = try Self.get(fixture, "api/calendar?month=\(month)")
    let decoded = try JSONDecoder().decode(ArchiveMonth.self, from: reply.body)
    #expect(decoded.days.map(\.date) == ArchiveCalendar.monthDates(month))
    #expect(decoded.summaries(lang: .vi).allSatisfy { $0.leadTitle != nil && $0.count > 0 })
    #expect(Set(decoded.days.map(\.count)).count > 5, "the heat map needs a spread of counts")
  }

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

  @Test func papersLeadWithTodaysPickAndOneIsNotReadyInVietnamese() throws {
    let fixture = try Self.fixture()
    let page = try APIClient.decode(PapersPage.self, from: Self.get(fixture, "api/papers?limit=30").body)
    let today = ArchiveCalendar.today(Self.now)
    #expect(page.today(Self.now)?.date == today)
    #expect(page.papers.map(\.date) == [0, 1, 3].compactMap { ArchiveCalendar.addDays(today, -$0) })
    #expect(page.papers.allSatisfy { $0.explainer(.en) != nil })
    #expect(page.papers.filter { $0.explainer(.vi) == nil }.count == 1, "the VI not-ready state has a paper")
    #expect(page.papers.allSatisfy { $0.finding(.en) != nil && $0.finding(.vi) != nil }, "each has its picture")
    #expect(page.papers.contains { $0.authors.isEmpty }, "a paper with no authors draws no author line")
    for paper in page.papers {
      #expect(try Self.get(fixture, "api/story/\(paper.itemId.prefix(8))?lang=en").status == 200, "\(paper.date) story")
      #expect(paper.paperURL?.host() == "labwire.news")
    }
    let first = try APIClient.decode(PapersPage.self, from: Self.get(fixture, "api/papers?limit=1").body)
    #expect(first.papers.count == 1)
  }

  @Test func theCatalogHasPapersWithNoRelationsAndPDFsToOpen() throws {
    let fixture = try Self.fixture()
    let page = try APIClient.decode(PapersPage.self, from: Self.get(fixture, "api/papers?limit=30").body)
    let catalog = try #require(page.catalog)
    #expect(catalog.trending.count == 2 && !catalog.moreRecent.isEmpty)
    let listings = catalog.trending + catalog.recent
    #expect(listings.allSatisfy { $0.relatedNews.isEmpty && $0.models.isEmpty }, "the empty-screen case")
    #expect(listings.allSatisfy { $0.pdfURL != nil }, "each is on arXiv, so each has a reader")
    let first = try #require(catalog.trending.first)
    #expect(!page.more(than: first).isEmpty)
    let pdf = try Self.get(fixture, "pdf/\(first.paperId)")
    #expect(pdf.status == 200 && pdf.contentType == "application/pdf" && pdf.body.starts(with: Data("%PDF".utf8)))
    #expect(try Self.get(fixture, "pdf/2612.00199").status == 404, "the paper whose PDF fails shows the retry state")
  }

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
      // The AnyRouter link has both cases: one model AnyRouter lists, and models it does not.
      let models = page.releases.flatMap(\.models)
      #expect(models.filter { $0.anyrouterURL != nil }.map(\.key) == ["hf:fernlab/fern-3-8b"])
      #expect(models.first { $0.key == "hf:fernlab/fern-3-8b" }?.anyrouterURL?.absoluteString == "https://anyrouter.dev/model/fernlab/fern-3-8b")
      #expect(models.contains { $0.anyrouterURL == nil })
      for release in page.releases {
        guard let story = release.story else { continue }
        #expect(story.title(in: lang) != nil, "\(release.id) \(lang) title")
        #expect(try Self.get(fixture, "api/story/\(story.id.prefix(8))?lang=en").status == 200)
      }
    }
  }

  @Test func modelHistoryPagesByBeforeAndFiltersOnTheServer() throws {
    let fixture = try Self.fixture()
    func page(_ query: String) throws -> ModelReleasesPage {
      try APIClient.decode(ModelReleasesPage.self, from: Self.get(fixture, "api/models?lang=en&limit=50\(query)").body)
    }
    let first = try page("")
    #expect(first.releases.count == 4 && first.byDay.count == 2)
    #expect(first.credit != nil)
    let cursor = try #require(first.nextBefore, "Show more has an older page to load")
    #expect(cursor == first.releases.last?.date)
    let older = try page("&before=\(cursor)")
    #expect(older.releases.map(\.family) == ["Plover-Lite", "Marlin-2"])
    #expect(older.releases.allSatisfy { $0.date < cursor })
    #expect(older.nextBefore == nil, "the end of the history")
    let flagship = try page("&filter=flagship")
    #expect(flagship.releases.map(\.family) == ["Fern-3", "Quill Swift", "Marlin-2"])
    #expect(flagship.releases.allSatisfy { $0.flagship } && flagship.nextBefore == nil)
    let upstream = try page("&filter=upstream")
    #expect(upstream.releases.allSatisfy { $0.upstream })
    #expect(!upstream.releases.contains { $0.family == "Tidecast" || $0.family == "Plover-Lite" })
    #expect(try page("&labs=fernlab,marlinworks").releases.map(\.family) == ["Fern-3", "Marlin-2"], "several labs, one of them past the first page")
    #expect(try page("&weights=open").releases.map(\.family) == ["Fern-3", "Pebble-Vision", "Plover-Lite"])
    #expect(try page("&weights=closed&ctx_min=200000").releases.map(\.family) == ["Quill Swift", "Marlin-2"], "a model with no stated context never passes a context filter")
    #expect(try page("&params_max=10").releases.map(\.family) == ["Fern-3", "Pebble-Vision", "Plover-Lite"], "no stated size, no match")
    #expect(try page("&params_min=100").releases.isEmpty)
    let facets = try #require(first.facets, "the first page carries the facets")
    #expect(facets.labs.count == 6 && facets.labs.allSatisfy { $0.count == 1 && $0.name == $0.key }, "facets list every lab")
    #expect(facets.offersContext)
    #expect(try page("&before=\(cursor)").facets == nil, "an older page carries none")
  }

  @Test func manyLabsAddsLabsThatTheSheetHidesBehindShowAll() throws {
    let url = try #require(Bundle.main.url(forResource: "appstore", withExtension: "json"))
    let fixture = try AppStoreFixture(data: Data(contentsOf: url), manyLabs: true)
    let page = try APIClient.decode(ModelReleasesPage.self, from: Self.get(fixture, "api/models?lang=en&limit=50").body)
    let labs = try #require(page.facets).labs
    #expect(labs.count == 16, "six labs with releases and ten without")
    #expect(labs.last?.key == "willowmereresearchwillowmereai" && (labs.last?.name.count ?? 0) > 50)
    #expect(Set(labs.map(\.key)).count == labs.count, "every key is its own")
  }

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
    // arxiv.org is the one real host: the PDF reader only opens arXiv links (PaperPDF.url), so the
    // catalog papers must be on it to show the reader. It is a public preprint archive, not a company.
    // anyrouter.dev is the other: a model's AnyRouter link (owner's TestFlight note, build 544) only
    // points there, and AnyRouter is the owner's own service.
    #expect(
      found == ["aidr.today", "labwire.news", "arxiv.org", "anyrouter.dev"], "the listing shows no placeholder host: \(found)")
    #expect(!text.localizedCaseInsensitiveContains("example"), "the listing shows no placeholder name")
    let raw = try String(contentsOf: #require(Bundle.main.url(forResource: "appstore", withExtension: "json")), encoding: .utf8)
    #expect(!raw.localizedCaseInsensitiveContains("example."), "appstore.json names a placeholder host")
  }
}
