#if DEBUG
import Foundation
import UIKit
import os

/// The App Store screenshot fixture (`-AIDR_FIXTURE appstore`, see
/// apps/ios/AppStore/screenshots.md). It answers the API from stories written
/// for the listing, so every screen runs its real code with no network: the
/// feed, a story, a month, a week, and the pictures, which are drawn here from
/// the topic color and glyph. It names no real company, product or person and
/// carries no publisher photo. Dates are today's, so the shots never go stale.
public struct AppStoreFixture: Sendable {
  /// `-AIDR_FIXTURE appstore` on the launch line.
  public static let argument = "AIDR_FIXTURE"
  public static let value = "appstore"
  /// The origin the app asks in fixture mode. `.invalid` never resolves, so a
  /// request that misses the fixture fails instead of reaching aidr.today.
  public static let base = URL(string: "https://fixture.invalid")!
  /// Its own content cache, so a feed saved from the live site never paints.
  public static let cacheDirectory = URL.temporaryDirectory.appending(path: "aidr-fixture", directoryHint: .isDirectory)

  public static var isRequested: Bool { UserDefaults.standard.string(forKey: argument) == value }
  /// `-AIDR_FIXTURE live`: the App Store screenshot run against the real site and
  /// its real pictures. Nothing is installed; it only hides the developer's controls.
  public static var liveRequested: Bool { UserDefaults.standard.string(forKey: argument) == "live" }
  /// `-aidr.ui.fixtureTrending YES`: the fixture feed names trending stories.
  public static var trendingRequested: Bool { UserDefaults.standard.bool(forKey: "aidr.ui.fixtureTrending") }
  /// `-aidr.ui.fixtureGallery YES`: stories carry their `media` (GalleryJourneyTests).
  /// Without it every story has only its picture, as the other journeys expect.
  public static var galleryRequested: Bool { UserDefaults.standard.bool(forKey: "aidr.ui.fixtureGallery") }
  /// `-aidr.ui.fixtureNoPicture <id>`: that story has no picture, for the
  /// layout of a story page with no hero (StoryJourneyTests).
  public static var noPictureStory: String? { UserDefaults.standard.string(forKey: "aidr.ui.fixtureNoPicture") }
  /// The clip every fixture video plays, bundled beside `appstore.json`.
  static let clipName = "gallery-clip"

  struct Source: Decodable, Sendable {
    let kind: String
    let author: String
    let url: String
    let quote: String
  }

  /// One more page of a story's viewer: a drawn picture, or a video that plays
  /// the bundled clip with a drawn poster. `page` varies the drawing.
  struct Media: Decodable, Sendable {
    let type: String
    let page: Int
  }

  struct Story: Decodable, Sendable {
    let id: String
    let category: String
    let tags: [String]
    let hoursAgo: Double
    let points: Int
    let url: String
    let title: String
    let titleVi: String
    let summary: String
    let summaryVi: String
    let sources: [Source]
    let media: [Media]?

    var shortId: String { String(id.prefix(8)) }
    /// The publisher the story credits: an invented host, never the app's own.
    var host: String { URL(string: url)?.host() ?? "" }
  }

  struct Bullet: Decodable, Sendable {
    let story: String
    let en: String
    let vi: String
  }

  /// A paper of the day, `daysAgo` before today, about one of the stories.
  struct Paper: Decodable, Sendable {
    let daysAgo: Int
    let story: String
    let paperId: String
    let title: String
    let titleVi: String?
    let authors: [String]
    let explainerEn: Explainer
    /// Null: the Vietnamese explainer is not written yet.
    let explainerVi: Explainer?
  }

  struct Explainer: Decodable, Sendable {
    let tldr: String
    let problem: String
    let idea: String
    let steps: [String]
    let result: String
    let limits: String

    var json: [String: Any] {
      ["tldr": tldr, "problem": problem, "idea": idea, "steps": steps, "result": result, "limits": limits]
    }
  }

  /// A model release, `daysAgo` before today, linked to one of the stories or to none.
  struct Release: Decodable, Sendable {
    let daysAgo: Int
    let family: String
    let org: String
    let kind: String
    let story: String?
    /// Other stories about the release, after `story`.
    let moreStories: [String]?
    let models: [Model]
  }

  struct Benchmark: Decodable, Sendable {
    let dataset: String
    let metric: String
    let value: Double
  }

  struct Model: Decodable, Sendable {
    let name: String
    let license: String?
    let params: Double?
    let contextTokens: Double?
    let priceInPerM: Double?
    let priceOutPerM: Double?
    let benchmarks: [Benchmark]?
  }

  struct Content: Decodable, Sendable {
    let stories: [Story]
    let digest: [Bullet]
    let learnedKeywords: [String]
    let weekIntroEn: String
    let weekIntroVi: String
    let papers: [Paper]
    let models: [Release]
  }

  public struct Reply: Sendable, Equatable {
    public var status: Int
    public var contentType: String
    public var body: Data
  }

  let content: Content
  /// The feed also carries `trending_posts` (the first three stories, both languages).
  let trending: Bool
  /// Stories carry `media_manifest` from their `media`.
  let gallery: Bool
  /// The story served with no `image_url`.
  let noPicture: String?

  public init(data: Data, trending: Bool = false, gallery: Bool = false, noPicture: String? = nil) throws {
    content = try APIClient.decode(Content.self, from: data)
    self.trending = trending
    self.gallery = gallery
    self.noPicture = noPicture
  }

  /// The answer for any URL, whatever its host: the API by path, and the
  /// pictures, which the rows ask for through /api/thumb and the story and
  /// brief pages ask for by their own URL.
  public func reply(to url: URL, now: Date = Date()) -> Reply {
    let parts = url.path().split(separator: "/").map(String.init)
    let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
    switch parts.count {
    case 2 where parts == ["api", "feed"]:
      return json(feed(now: now))
    case 2 where parts == ["api", "papers"]:
      let limit = query.first { $0.name == "limit" }?.value.flatMap { Int($0) } ?? 14
      return json(papers(limit: limit, now: now))
    case 2 where parts == ["api", "models"]:
      return json(models(lang: query.first { $0.name == "lang" }?.value == "vi" ? .vi : .en, now: now))
    case 3 where parts[0] == "api" && parts[1] == "story":
      return story(parts[2]).map { json(item($0, now: now)) } ?? .notFound
    case 2 where parts == ["api", "calendar"]:
      return query.first { $0.name == "month" }?.value.flatMap { month($0, now: now) }.map(json) ?? .notFound
    case 3 where parts[0] == "api" && parts[1] == "week":
      return week(parts[2], now: now).map(json) ?? .notFound
    case 2 where parts[0] == "date" && parts[1].hasSuffix(".md"):
      let lang = query.first { $0.name == "lang" }?.value == "vi" ? Lang.vi : Lang.en
      return day(String(parts[1].dropLast(3)), lang: lang, now: now) ?? .notFound
    case 3 where parts[0] == "api" && parts[1] == "thumb":
      return story(parts[2]).map { picture($0, shape: .square) } ?? .notFound
    case 2 where parts[0] == "tiles" && parts[1].hasSuffix(".png"):
      let shape = query.first { $0.name == "shape" }?.value.flatMap(Shape.init(rawValue:)) ?? .wide
      let page = query.first { $0.name == "page" }?.value.flatMap { Int($0) } ?? 1
      return story(String(parts[1].dropLast(4))).map { picture($0, shape: shape, page: page) } ?? .notFound
    default:
      return .notFound
    }
  }

  // MARK: Routes

  private func story(_ id: String) -> Story? {
    content.stories.first { $0.shortId == id.prefix(8) }
  }

  /// The picture's shape follows the frame that shows it: the cards and the
  /// day page are 16:9, the Weeks hero is 16:10, the Weeks and edition tiles
  /// are 4:3, a row thumbnail is square. Weeks cards show pictures whole, so
  /// a shape that differs from the frame would draw bands beside it.
  enum Shape: String {
    case square, wide, weeks, tile

    var size: CGSize {
      switch self {
      case .square: return CGSize(width: 600, height: 600)
      case .wide: return CGSize(width: 1280, height: 720)
      case .weeks: return CGSize(width: 1280, height: 800)
      case .tile: return CGSize(width: 1200, height: 900)
      }
    }
  }

  /// `page` above 1 is one of the story's `media` pictures, drawn apart from its hero.
  static func pictureURL(_ story: Story, shape: Shape = .wide, page: Int = 1) -> String {
    var query: [String] = []
    if shape != .wide { query.append("shape=\(shape.rawValue)") }
    if page > 1 { query.append("page=\(page)") }
    return "https://aidr.today/tiles/\(story.shortId).png" + (query.isEmpty ? "" : "?" + query.joined(separator: "&"))
  }

  /// A video the fixture never serves: the system player opens `localVideo(for:)` instead.
  static func videoURL(_ story: Story, page: Int) -> String {
    "https://aidr.today/tiles/\(story.shortId)-\(page).mp4"
  }

  /// `media_manifest` from the story's `media`, in its order.
  private func manifest(_ story: Story) -> [String: Any]? {
    guard gallery, let media = story.media, !media.isEmpty else { return nil }
    let assets: [[String: Any]] = media.map { asset -> [String: Any] in
      let still = Self.pictureURL(story, page: asset.page)
      if asset.type == "video" {
        return ["type": "video", "url": Self.videoURL(story, page: asset.page), "poster_url": still] as [String: Any]
      }
      return ["type": "image", "url": still] as [String: Any]
    }
    return ["assets": assets]
  }

  private func feed(now: Date) -> [String: Any] {
    let today = ArchiveCalendar.today(now)
    var counts: [String: Int] = [:]
    var tags: [String: Int] = [:]
    for story in content.stories {
      counts[story.category, default: 0] += 1
      for tag in story.tags { tags[tag, default: 0] += 1 }
    }
    let byId = Dictionary(uniqueKeysWithValues: content.stories.map { ($0.id, $0) })
    func bullets(_ text: (Bullet) -> String) -> [[String: Any]] {
      content.digest.compactMap { bullet in
        guard let story = byId[bullet.story] else { return nil }
        return [
          "text": text(bullet), "item_ids": [story.id], "image_url": Self.pictureURL(story),
          "image_item_id": story.id,
        ] as [String: Any]
      }
    }
    var object: [String: Any] = [
      "tldr": ["date": today, "bullets_en": bullets(\.en), "bullets_vi": bullets(\.vi)] as [String: Any],
      "days": [
        ["date": today, "items": content.stories.map { item($0, now: now) }, "category_counts": counts] as [String: Any]
      ],
      "categories": counts.sorted { ($0.value, $1.key) > ($1.value, $0.key) }
        .map { ["name": $0.key, "count": $0.value] as [String: Any] },
      "trending": tags.sorted { ($0.value, $1.key) > ($1.value, $0.key) }.prefix(6)
        .map { ["tag": $0.key, "count": $0.value] as [String: Any] },
      "learned_keywords": content.learnedKeywords,
      "total_stories": content.stories.count,
      "updated_at": Int64(now.timeIntervalSince1970 * 1000),
    ]
    if trending {
      let posted = Int64(now.timeIntervalSince1970) - 3600
      object["trending_posts"] = content.stories.prefix(3).enumerated().flatMap { index, story -> [[String: Any]] in
        ["en", "vi"].map { ["id": story.id, "lang": $0, "posted_at": posted - Int64(index) * 60] as [String: Any] }
      }
    }
    return object
  }

  /// One source for each category, as a real edition has several: the taste test's deck takes at most two cards from a source.
  static func sourceID(_ story: Story) -> String {
    "aidr-" + story.category.lowercased().replacingOccurrences(of: " ", with: "-")
  }

  private func item(_ story: Story, now: Date) -> [String: Any] {
    let published = Int64(publishedAt(story, now: now).timeIntervalSince1970)
    let rank = content.stories.firstIndex { $0.id == story.id } ?? 0
    var object: [String: Any] = [
      "id": story.id, "url": story.url, "title": story.title, "title_vi": story.titleVi,
      "summary": story.summary, "summary_vi": story.summaryVi, "category": story.category,
      "published_at": published, "points": story.points, "comments": 0,
      "rank_score": Double(content.stories.count - rank), "source_id": Self.sourceID(story), "tags": story.tags,
      "image_url": Self.pictureURL(story), "vote_net": 0,
      "permalink": "https://aidr.today/\(story.shortId)",
      "sources": story.sources.enumerated().map { index, source in
        [
          "kind": source.kind, "author": source.author, "url": source.url, "quote": source.quote,
          "posted_at": published - Int64(index + 1) * 1800,
        ] as [String: Any]
      },
    ]
    if let manifest = manifest(story) { object["media_manifest"] = manifest }
    if story.id == noPicture { object.removeValue(forKey: "image_url") }
    return object
  }

  /// Stories read as earlier than 9:41, the clock of the screenshots, whatever
  /// the hour of the run: `hoursAgo` before 9:30 in StoryDetail's time zone,
  /// the one the story page prints its clock in. Before that hour it is the
  /// morning before, so no story is published in the future.
  private func publishedAt(_ story: Story, now: Date) -> Date {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = StoryDetail.timeZone
    var published = calendar.startOfDay(for: now).addingTimeInterval(9.5 * 3600 - story.hoursAgo * 3600)
    if published > now { published = published.addingTimeInterval(-86_400) }
    return published
  }

  /// How many stories the calendar counts for a day.
  private static func count(epochDay day: Int) -> Int { 9 + (day * 37) % 29 }

  /// Every day of the month up to today has an edition, led by one of the stories.
  private func month(_ month: String, now: Date) -> [String: Any]? {
    let today = ArchiveCalendar.today(now)
    guard ArchiveCalendar.daysInMonth(month) != nil else { return nil }
    let stories = content.stories
    let days: [[String: Any]] = ArchiveCalendar.monthDates(month)
      .filter { ArchiveCalendar.isArchiveDate($0, today: today) }
      .compactMap { date in
        guard let day = ArchiveCalendar.epochDay(date) else { return nil }
        let lead = stories[day % stories.count]
        return [
          "date": date, "count": Self.count(epochDay: day), "lead_id": lead.id, "title": lead.title,
          "title_vi": lead.titleVi, "image_url": Self.pictureURL(lead), "tags": lead.tags,
        ] as [String: Any]
      }
    return ["month": month, "days": days]
  }

  /// Ten stories per issue, in an order that changes from week to week.
  private func week(_ week: String, now: Date) -> [String: Any]? {
    guard let bounds = ArchiveCalendar.weekBounds(week), let issue = ArchiveCalendar.issue(week) else { return nil }
    let stories = content.stories
    let ranked = (0..<min(10, stories.count)).map { stories[($0 + issue) % stories.count] }
    // The newest week's lead is the Weeks hero (16:10); every other picture is a 4:3 tile.
    let hero = week == ArchiveCalendar.weeks(today: ArchiveCalendar.today(now)).first
    return [
      "week": week, "issue": issue, "start_date": bounds.start, "end_date": bounds.end,
      "intro_en": content.weekIntroEn, "intro_vi": content.weekIntroVi,
      "provisional": week == ArchiveCalendar.isoWeek(ofDate: ArchiveCalendar.today(now)),
      "created_at": Int64(now.timeIntervalSince1970 * 1000),
      "stories": ranked.enumerated().map { index, story in
        [
          "rank": index + 1, "item_id": story.id, "title": story.title, "title_vi": story.titleVi,
          "text_en": story.summary, "text_vi": story.summaryVi, "category": story.category,
          "source": story.host, "image_url": Self.pictureURL(story, shape: hero && index == 0 ? .weeks : .tile),
        ] as [String: Any]
      },
    ]
  }

  /// One day's Markdown twin: the digest, the stories led by the day's lead
  /// (as in the month), and the rest counted as "more", so the total matches
  /// the number the calendar shows for the day.
  private func day(_ date: String, lang: Lang, now: Date) -> Reply? {
    guard ArchiveCalendar.isArchiveDate(date, today: ArchiveCalendar.today(now)), let epoch = ArchiveCalendar.epochDay(date)
    else { return nil }
    let stories = content.stories
    let start = epoch % stories.count
    let counted = Self.count(epochDay: epoch)
    let ranked = (0..<min(stories.count, counted)).map { stories[(start + $0) % stories.count] }
    let vi = lang == .vi
    func link(_ story: Story) -> String { "https://aidr.today/\(story.shortId)?lang=\(lang.rawValue)" }
    let byId = Dictionary(uniqueKeysWithValues: stories.map { ($0.id, $0) })
    var lines = [vi ? "# Tin AI ngày \(date)" : "# AI news for \(date)", "", "## AI;DR", ""]
    for bullet in content.digest {
      guard let story = byId[bullet.story] else { continue }
      lines.append("- \(vi ? bullet.vi : bullet.en) ([\(vi ? "tin" : "story")](\(link(story))))")
    }
    lines += ["", vi ? "## Tin xếp hạng" : "## Ranked stories", ""]
    for (index, story) in ranked.enumerated() {
      lines.append("\(index + 1). [\(vi ? story.titleVi : story.title)](\(link(story))) — \(story.category) · \(story.host)")
    }
    let more = counted - ranked.count
    if more > 0 { lines += ["", vi ? "Còn \(more) tin khác trên trang HTML." : "\(more) more stories on the HTML page."] }
    return Reply(status: 200, contentType: "text/markdown", body: Data((lines.joined(separator: "\n") + "\n").utf8))
  }

  /// The newest picks first; the dates follow today, so one is always today's.
  private func papers(limit: Int, now: Date) -> [String: Any] {
    let today = ArchiveCalendar.today(now)
    let rows: [[String: Any]] = content.papers.sorted { $0.daysAgo < $1.daysAgo }.prefix(limit).compactMap { paper in
      guard let date = ArchiveCalendar.addDays(today, -paper.daysAgo), let story = self.story(paper.story) else { return nil }
      return [
        "date": date, "item_id": story.id, "paper_id": paper.paperId, "title": paper.title,
        "title_vi": Self.orNull(paper.titleVi), "authors": paper.authors,
        "paper_url": "https://labwire.news/papers/\(paper.paperId)",
        "signals": ["upvotes": 120, "mentions": 2, "importance": 7, "points": 0, "score": 20] as [String: Any],
        "explainer_en": paper.explainerEn.json, "explainer_vi": Self.orNull(paper.explainerVi?.json),
      ] as [String: Any]
    }
    return ["papers": rows]
  }

  /// The releases of the last 14 days, newest day first, with story titles in `lang`.
  private func models(lang: Lang, now: Date) -> [String: Any] {
    let today = ArchiveCalendar.today(now)
    let releases: [[String: Any]] = content.models.sorted { $0.daysAgo < $1.daysAgo }.compactMap { release in
      guard let date = ArchiveCalendar.addDays(today, -release.daysAgo), let day = ArchiveCalendar.epochDay(date) else {
        return nil
      }
      let released = Int64(day) * 86_400 + 3600
      let open = release.kind == "open-weight"
      let models: [[String: Any]] = release.models.map { model in
        let slug = "\(release.org)/\(model.name.lowercased().replacingOccurrences(of: " ", with: "-"))"
        return [
          "key": (open ? "hf:" : "api:") + slug, "name": model.name, "kind": release.kind, "released_at": released,
          "license": Self.orNull(model.license), "params": Self.orNull(model.params),
          "context_tokens": Self.orNull(model.contextTokens), "price_in_per_m": Self.orNull(model.priceInPerM),
          "price_out_per_m": Self.orNull(model.priceOutPerM), "task": NSNull(),
          "weights_url": Self.orNull(open ? "https://labwire.news/models/\(slug)" : nil),
          "api_url": Self.orNull(open ? nil : "https://labwire.news/api-models/\(slug)"),
          "benchmarks": (model.benchmarks ?? []).map { ["dataset": $0.dataset, "metric": $0.metric, "value": $0.value] as [String: Any] },
        ] as [String: Any]
      }
      let stories: [[String: Any]] = ([release.story].compactMap { $0 } + (release.moreStories ?? [])).compactMap { self.story($0) }.map { story in
        [
          "id": story.id, "title": lang == .vi ? story.titleVi : story.title, "title_lang": lang.rawValue,
          "path": "/\(story.shortId)?lang=\(lang.rawValue)", "published_at": released,
        ] as [String: Any]
      }
      return [
        "id": "\(date):\(release.org)/\(release.family.lowercased())", "family": release.family, "org": release.org,
        "date": date, "released_at": released, "kind": release.kind, "importance": NSNull(), "models": models,
        "stories": stories,
      ] as [String: Any]
    }
    return ["lang": lang.rawValue, "days": ModelReleasesPage.window, "before": NSNull(), "available_langs": ["en", "vi"], "releases": releases]
  }

  /// A JSON null where the value is missing.
  private static func orNull(_ value: Any?) -> Any { value ?? NSNull() }

  private func json(_ object: [String: Any]) -> Reply {
    let body = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
    return Reply(status: 200, contentType: "application/json", body: body)
  }

  private func picture(_ story: Story, shape: Shape, page: Int = 1) -> Reply {
    // Another page of the same story moves its rings, so paging shows a change.
    let seed = (content.stories.firstIndex { $0.id == story.id } ?? 0) + (page - 1) * 5
    let size = shape.size
    return Reply(status: 200, contentType: "image/png", body: Self.tile(category: story.category, seed: seed, size: size))
  }

  // MARK: Pictures

  /// A picture the project draws itself: a diagonal gradient in the topic's
  /// two inks, a few soft rings, and the topic glyph in white.
  static func tile(category: String, seed: Int, size: CGSize) -> Data {
    let color = Topic.color(forCategory: category)
    let deep = uiColor(color.light)
    let bright = uiColor(color.dark)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
      let cg = context.cgContext
      let colors = [deep.cgColor, bright.cgColor] as CFArray
      if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1]) {
        cg.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: size.width, y: size.height), options: [])
      }
      let side = min(size.width, size.height)
      for ring in 0..<3 {
        let radius = side * (0.32 + 0.18 * CGFloat((seed + ring) % 3))
        let x = size.width * CGFloat((seed * 37 + ring * 53) % 100) / 100
        let y = size.height * CGFloat((seed * 61 + ring * 29) % 100) / 100
        cg.setFillColor(UIColor.white.withAlphaComponent(0.07 + 0.04 * CGFloat(ring)).cgColor)
        cg.fillEllipse(in: CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2))
      }
      let config = UIImage.SymbolConfiguration(pointSize: side * 0.3, weight: .semibold)
      if let glyph = UIImage(systemName: TopicGlyph.symbol(forCategory: category), withConfiguration: config)?
        .withTintColor(UIColor.white.withAlphaComponent(0.92), renderingMode: .alwaysOriginal)
      {
        let box = glyph.size
        glyph.draw(in: CGRect(x: (size.width - box.width) / 2, y: (size.height - box.height) / 2, width: box.width, height: box.height))
      }
    }
  }

  static func uiColor(_ hex: String) -> UIColor {
    let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255, alpha: 1)
  }
}

extension AppStoreFixture.Reply {
  static let notFound = AppStoreFixture.Reply(status: 404, contentType: "text/plain", body: Data("not in the fixture".utf8))
}

extension AppStoreFixture {
  /// The file the system player opens for `url`. AVFoundation loads media
  /// itself, past `AppStoreFixtureProtocol`, so in fixture mode every video
  /// plays the clip bundled with the app. Nil outside the fixture.
  public static func localVideo(for url: URL, bundle: Bundle = .main) -> URL? {
    guard isRequested, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
    return bundle.url(forResource: clipName, withExtension: "mp4")
  }

  /// Called first at launch. With `-AIDR_FIXTURE appstore`, every http(s)
  /// request of the shared session is answered from `appstore.json` in
  /// `bundle`, and the caches start empty. A fixture that is missing or does
  /// not decode stops the app: a screenshot run must never fall back to the live site.
  @discardableResult
  public static func installIfRequested(bundle: Bundle = .main) -> Bool {
    guard isRequested else { return false }
    guard let url = bundle.url(forResource: "appstore", withExtension: "json") else {
      fatalError("-AIDR_FIXTURE appstore: appstore.json is not in the app bundle")
    }
    let fixture: AppStoreFixture
    do {
      fixture = try AppStoreFixture(
        data: Data(contentsOf: url), trending: trendingRequested, gallery: galleryRequested, noPicture: noPictureStory)
    } catch {
      fatalError("-AIDR_FIXTURE appstore: appstore.json does not decode: \(error)")
    }
    if galleryRequested, bundle.url(forResource: clipName, withExtension: "mp4") == nil {
      fatalError("-AIDR_FIXTURE appstore: \(clipName).mp4 is not in the app bundle")
    }
    try? FileManager.default.removeItem(at: cacheDirectory)
    // Settings reads the saved edition when it opens, before any fetch: seed the feed, so the row is not "None yet".
    let now = Date()
    try? ContentCache(directory: cacheDirectory).write(
      fixture.reply(to: base.appending(path: "api/feed"), now: now).body, meta: ContentMeta(fetchedAt: now), for: .feed)
    URLCache.shared = URLCache(memoryCapacity: 64 * 1024 * 1024, diskCapacity: 0)
    AppStoreFixtureProtocol.fixture.withLock { $0 = fixture }
    URLProtocol.registerClass(AppStoreFixtureProtocol.self)
    return true
  }
}

/// Answers every http(s) request of the shared session from the fixture.
final class AppStoreFixtureProtocol: URLProtocol, @unchecked Sendable {
  static let fixture = OSAllocatedUnfairLock<AppStoreFixture?>(initialState: nil)

  override class func canInit(with request: URLRequest) -> Bool {
    ["http", "https"].contains(request.url?.scheme?.lowercased() ?? "")
  }

  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let fixture = Self.fixture.withLock({ $0 }) else {
      client?.urlProtocol(self, didFailWithError: URLError(.cannotConnectToHost))
      return
    }
    let reply = fixture.reply(to: url)
    let headers = ["Content-Type": reply.contentType, "Cache-Control": "no-store"]
    guard let response = HTTPURLResponse(url: url, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: headers)
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
      return
    }
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: reply.body)
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}
#endif
