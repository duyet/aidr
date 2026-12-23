#if DEBUG
import Foundation
import UIKit
import os

public struct AppStoreFixture: Sendable {
  public static let argument = "AIDR_FIXTURE"
  public static let value = "appstore"
  public static let base = URL(string: "https://fixture.invalid")!
  public static let cacheDirectory = URL.temporaryDirectory.appending(path: "aidr-fixture", directoryHint: .isDirectory)

  public static var isRequested: Bool { UserDefaults.standard.string(forKey: argument) == value }
  public static var liveRequested: Bool { UserDefaults.standard.string(forKey: argument) == "live" }
  public static var trendingRequested: Bool { UserDefaults.standard.bool(forKey: "aidr.ui.fixtureTrending") }
  public static var galleryRequested: Bool { UserDefaults.standard.bool(forKey: "aidr.ui.fixtureGallery") }
  public static var noPictureStory: String? { UserDefaults.standard.string(forKey: "aidr.ui.fixtureNoPicture") }
  public static var leadStory: String? { UserDefaults.standard.string(forKey: "aidr.ui.fixtureLead") }
  public static var manyLabsRequested: Bool { UserDefaults.standard.bool(forKey: "aidr.ui.fixtureManyLabs") }
  static let clipName = "gallery-clip"

  struct Source: Decodable, Sendable {
    let kind: String
    let author: String
    let url: String
    let quote: String
  }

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
    var host: String { URL(string: url)?.host() ?? "" }
  }

  struct Bullet: Decodable, Sendable {
    let story: String
    let en: String
    let vi: String
  }

  struct Paper: Decodable, Sendable {
    let daysAgo: Int
    let story: String
    let paperId: String
    let title: String
    let titleVi: String?
    let authors: [String]
    let explainerEn: Explainer
    let explainerVi: Explainer?
    let findings: JSONValue?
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

  struct Release: Decodable, Sendable {
    let daysAgo: Int
    let family: String
    let org: String
    let kind: String
    let story: String?
    /// Other stories about the release, after `story`.
    let moreStories: [String]?
    let upstream: Bool?
    let flagship: Bool?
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
    /// The id AnyRouter lists the model under; the page is served as `anyrouter_url`.
    let anyrouterId: String?
    let announcementUrl: String?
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
  let trending: Bool
  let gallery: Bool
  let noPicture: String?
  let lead: String?
  let manyLabs: Bool

  public init(
    data: Data, trending: Bool = false, gallery: Bool = false, noPicture: String? = nil, lead: String? = nil,
    manyLabs: Bool = false
  ) throws {
    content = try APIClient.decode(Content.self, from: data)
    self.trending = trending
    self.gallery = gallery
    self.noPicture = noPicture
    self.lead = lead
    self.manyLabs = manyLabs
  }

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
      return json(models(lang: query.first { $0.name == "lang" }?.value == "vi" ? .vi : .en, query: query, now: now))
    case 2 where parts[0] == "pdf":
      // "…99" stands for a PDF that will not download, for the retry state.
      return parts[1].hasSuffix("99") ? .notFound : Reply(status: 200, contentType: "application/pdf", body: Self.pdf(id: parts[1], pages: 3))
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

  static func pictureURL(_ story: Story, shape: Shape = .wide, page: Int = 1) -> String {
    var query: [String] = []
    if shape != .wide { query.append("shape=\(shape.rawValue)") }
    if page > 1 { query.append("page=\(page)") }
    return "https://aidr.today/tiles/\(story.shortId).png" + (query.isEmpty ? "" : "?" + query.joined(separator: "&"))
  }

  static func videoURL(_ story: Story, page: Int) -> String {
    "https://aidr.today/tiles/\(story.shortId)-\(page).mp4"
  }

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
      let ordered = content.digest.filter { $0.story == lead } + content.digest.filter { $0.story != lead }
      return ordered.compactMap { bullet in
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

  private func publishedAt(_ story: Story, now: Date) -> Date {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = StoryDetail.timeZone
    var published = calendar.startOfDay(for: now).addingTimeInterval(9.5 * 3600 - story.hoursAgo * 3600)
    if published > now { published = published.addingTimeInterval(-86_400) }
    return published
  }

  private static func count(epochDay day: Int) -> Int { 9 + (day * 37) % 29 }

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

  private func week(_ week: String, now: Date) -> [String: Any]? {
    guard let bounds = ArchiveCalendar.weekBounds(week), let issue = ArchiveCalendar.issue(week) else { return nil }
    let stories = content.stories
    let ranked = (0..<min(10, stories.count)).map { stories[($0 + issue) % stories.count] }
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
        "findings": Self.orNull(
          paper.findings.flatMap { try? JSONSerialization.jsonObject(with: JSONEncoder().encode($0)) }),
      ] as [String: Any]
    }
    return ["papers": rows, "catalog": catalog(now: now)]
  }

  /// Catalog papers with no news or models, as most of them have: the reader
  /// still gets more papers under them and a PDF to open.
  private func catalog(now: Date) -> [String: Any] {
    let today = ArchiveCalendar.today(now)
    func listing(_ id: String, _ title: String, daysAgo: Int, upvotes: Int, trending: Bool) -> [String: Any] {
      [
        "paper_id": id, "title": title, "authors": ["Mira Holt", "Teo Vance"],
        "listed_on": ArchiveCalendar.addDays(today, -daysAgo) ?? today, "upvotes": upvotes,
        "sources": trending ? ["hf-daily", "hf-trending"] : ["hf-daily"],
        "paper_url": "https://arxiv.org/abs/\(id)", "related_news": [], "models": [],
      ]
    }
    return [
      "trending": [
        listing("2612.00101", "Field Notes on Sparse Routers: A Small Study", daysAgo: 1, upvotes: 88, trending: true),
        listing("2612.00199", "Long Context Without the Cost", daysAgo: 2, upvotes: 41, trending: true),
      ],
      "recent": [
        listing("2612.00150", "Tiny Vision Models on Phones", daysAgo: 1, upvotes: 30, trending: false),
        listing("2612.00120", "Checking Agent Plans Before They Run", daysAgo: 3, upvotes: 22, trending: false),
      ],
    ]
  }

  /// A small PDF: `pages` pages that each name the paper and the page.
  static func pdf(id: String, pages: Int) -> Data {
    let bounds = CGRect(x: 0, y: 0, width: 612, height: 792)
    return UIGraphicsPDFRenderer(bounds: bounds).pdfData { context in
      for page in 1...pages {
        context.beginPage()
        let text = "Fixture paper \(id)\nPage \(page) of \(pages)" as NSString
        text.draw(in: bounds.insetBy(dx: 72, dy: 72), withAttributes: [.font: UIFont.systemFont(ofSize: 28)])
      }
    }
  }

  /// A fixture page holds at most this many releases, so the first page has older history to load.
  static let modelsPageSize = 4
  /// How many models state a context window: past the floor the sheet needs to offer the Context filter.
  static let knownContext = 24
  /// The key the server gives a lab: its name in lowercase letters and digits.
  static func labKey(_ name: String) -> String { name.lowercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber) } }
  /// Labs with no release in the fixture, for a filter sheet that has to hide some behind "Show all labs". Made up, but as
  /// long as the real ones: the last four are as wide as a phone or more.
  static let extraLabs = [
    "Aurelia Labs", "Birchwood Systems", "Cinder Analytics", "Dunmore Research", "Eastgate Computing", "Fjord Machines",
    "Kestrel Advanced Institute of Science and Technology", "Marrowfield University Centre for Artificial Intelligence Research",
    "Saltmarsh Data and Artificial Intelligence Authority", "Willowmere Research / Willowmere AI / 柳林研究院（杭州）有限公司",
  ]

  private func models(lang: Lang, query: [URLQueryItem], now: Date) -> [String: Any] {
    func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
    let today = ArchiveCalendar.today(now)
    func number(_ name: String) -> Double? { value(name).flatMap { Double($0) } }
    let tier = value("filter") ?? "all"
    let labs = Set((value("labs") ?? "").split(separator: ",").map(String.init))
    let weights = value("weights")
    let (contextMin, contextMax) = (number("ctx_min"), number("ctx_max"))
    let (paramsMin, paramsMax) = (number("params_min"), number("params_max"))
    func within(_ n: Double?, _ low: Double?, _ high: Double?) -> Bool {
      guard low != nil || high != nil else { return true }
      guard let n else { return false }
      return n >= (low ?? 0) && n <= (high ?? .infinity)
    }
    func kept(_ release: Release) -> Bool {
      if tier == "flagship", !(release.flagship ?? false) { return false }
      if tier == "upstream", !(release.upstream ?? true) { return false }
      if !labs.isEmpty, !labs.contains(release.org) { return false }
      if let weights, (weights == "open") != (release.kind == "open-weight") { return false }
      return release.models.contains { model in
        within(model.contextTokens, contextMin, contextMax) && within(model.params.map { $0 / 1e9 }, paramsMin, paramsMax)
      }
    }
    let before = value("before")
    let size = min(max(value("limit").flatMap { Int($0) } ?? Self.modelsPageSize, 1), Self.modelsPageSize)
    let matching: [(date: String, release: Release)] = content.models.sorted { $0.daysAgo < $1.daysAgo }.compactMap { release in
      guard let date = ArchiveCalendar.addDays(today, -release.daysAgo), before.map({ date < $0 }) ?? true else { return nil }
      guard kept(release) else { return nil }
      return (date: date, release: release)
    }
    var labFacets: [[String: Any]] = Dictionary(grouping: content.models, by: \.org).map { org, releases in
      ["key": org, "name": org, "count": releases.count] as [String: Any]
    }.sorted { ($0["name"] as? String ?? "") < ($1["name"] as? String ?? "") }
    if manyLabs {
      labFacets += Self.extraLabs.map { ["key": Self.labKey($0), "name": $0, "count": 0] as [String: Any] }
    }
    let facets: Any = before == nil ? ["labs": labFacets, "context": ["known": Self.knownContext]] as [String: Any] : NSNull()
    var count = min(size, matching.count)
    while count < matching.count, matching[count].date == matching[count - 1].date { count += 1 }
    let releases: [[String: Any]] = matching.prefix(count).compactMap { date, release in
      guard let day = ArchiveCalendar.epochDay(date) else { return nil }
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
          "source_url": NSNull(), "announcement_url": Self.orNull(model.announcementUrl),
          "anyrouter_url": Self.orNull(model.anyrouterId.map { "https://anyrouter.dev/model/\($0)" }),
          "benchmarks": (model.benchmarks ?? []).map { ["dataset": $0.dataset, "metric": $0.metric, "value": $0.value] as [String: Any] },
        ] as [String: Any]
      }
      // The lead story has a picture; the stories after it have none, so a screenshot shows both row layouts.
      let stories: [[String: Any]] = ([release.story].compactMap { $0 } + (release.moreStories ?? [])).compactMap { self.story($0) }.map { story in
        let leads = story.id == release.story && story.id != noPicture
        return [
          "id": story.id, "title": lang == .vi ? story.titleVi : story.title, "title_lang": lang.rawValue,
          "path": "/\(story.shortId)?lang=\(lang.rawValue)", "published_at": released,
          "image_url": leads ? Self.pictureURL(story) : NSNull(),
        ] as [String: Any]
      }
      return [
        "id": "\(date):\(release.org)/\(release.family.lowercased())", "family": release.family, "org": release.org,
        "date": date, "released_at": released, "kind": release.kind, "importance": NSNull(),
        "upstream": release.upstream ?? true, "flagship": release.flagship ?? false, "models": models, "stories": stories,
      ] as [String: Any]
    }
    let nextBefore: Any = count < matching.count ? matching[count - 1].date : NSNull()
    return [
      "lang": lang.rawValue, "days": NSNull(), "before": Self.orNull(before), "next_before": nextBefore,
      "facets": facets,
      "credit": [
        "name": "Labwire History", "url": "https://labwire.news/history", "license": "CC BY 4.0",
        "license_url": "https://labwire.news/license",
      ],
      "available_langs": ["en", "vi"], "releases": releases,
    ]
  }

  private static func orNull(_ value: Any?) -> Any { value ?? NSNull() }

  private func json(_ object: [String: Any]) -> Reply {
    let body = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
    return Reply(status: 200, contentType: "application/json", body: body)
  }

  private func picture(_ story: Story, shape: Shape, page: Int = 1) -> Reply {
    let seed = (content.stories.firstIndex { $0.id == story.id } ?? 0) + (page - 1) * 5
    let size = shape.size
    return Reply(status: 200, contentType: "image/png", body: Self.tile(category: story.category, seed: seed, size: size))
  }

  // MARK: Pictures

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
  public static func localVideo(for url: URL, bundle: Bundle = .main) -> URL? {
    guard isRequested, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
    return bundle.url(forResource: clipName, withExtension: "mp4")
  }

  @discardableResult
  public static func installIfRequested(bundle: Bundle = .main) -> Bool {
    guard isRequested else { return false }
    guard let url = bundle.url(forResource: "appstore", withExtension: "json") else {
      fatalError("-AIDR_FIXTURE appstore: appstore.json is not in the app bundle")
    }
    let fixture: AppStoreFixture
    do {
      fixture = try AppStoreFixture(
        data: Data(contentsOf: url), trending: trendingRequested, gallery: galleryRequested, noPicture: noPictureStory,
        lead: leadStory, manyLabs: manyLabsRequested)
    } catch {
      fatalError("-AIDR_FIXTURE appstore: appstore.json does not decode: \(error)")
    }
    if galleryRequested, bundle.url(forResource: clipName, withExtension: "mp4") == nil {
      fatalError("-AIDR_FIXTURE appstore: \(clipName).mp4 is not in the app bundle")
    }
    try? FileManager.default.removeItem(at: cacheDirectory)
    let now = Date()
    try? ContentCache(directory: cacheDirectory).write(
      fixture.reply(to: base.appending(path: "api/feed"), now: now).body, meta: ContentMeta(fetchedAt: now), for: .feed)
    URLCache.shared = URLCache(memoryCapacity: 64 * 1024 * 1024, diskCapacity: 0)
    AppStoreFixtureProtocol.fixture.withLock { $0 = fixture }
    URLProtocol.registerClass(AppStoreFixtureProtocol.self)
    return true
  }
}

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
