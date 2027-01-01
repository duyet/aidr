import Foundation

public struct StorySourceRow: Equatable, Sendable, Identifiable {
  public var id: String
  public var kind: String
  public var label: String
  public var host: String?
  public var quote: String?
  public var url: URL?

  static let originalID = "article"
  /// The article the story is about. It is always the first row.
  public var isOriginal: Bool { id == Self.originalID }
}

public struct StoryMetaLine: Equatable, Sendable {
  public var topic: String?
  public var topicColor: TopicColor
  public var parts: [String]
}

public struct StoryVideo: Equatable, Sendable {
  public var url: URL
  public var poster: URL?
}

public enum StoryMedia: Equatable, Sendable {
  case picture(URL)
  case video(StoryVideo)

  public var isVideo: Bool {
    if case .video = self { true } else { false }
  }

  public var still: URL? {
    switch self {
    case .picture(let url): url
    case .video(let video): video.poster
    }
  }
}

public struct StoryHeadline: Equatable, Sendable {
  public var text: String
  public var isOriginal: Bool
}

public enum StoryDetail {
  public static let timeZone = TimeZone(identifier: "Asia/Ho_Chi_Minh") ?? .gmt

  // MARK: Meta line

  static func formatter(_ pattern: String, locale: String) -> DateFormatter {
    let f = DateFormatter()
    f.locale = Locale(identifier: locale)
    f.timeZone = timeZone
    f.dateFormat = pattern
    return f
  }

  public static func dateLabel(_ date: Date, lang: Lang) -> String {
    let f = lang == .vi ? formatter("d MMM, yyyy", locale: "vi_VN") : formatter("MMM d, yyyy", locale: "en_US")
    return f.string(from: date)
  }

  public static func clock(
    _ date: Date, lang: Lang = .en, hour24: Bool = FreshnessLabel.deviceUses24Hour()
  ) -> String {
    FreshnessLabel.clock(date, lang: lang, timeZone: timeZone, hour24: hour24)
  }

  public static func sourceCount(_ item: Item) -> Int {
    let rows = sources(item)
    return rows.main.count + rows.more.count
  }

  public static func dateLine(_ item: Item, lang: Lang) -> String? {
    item.publishedDate.map { dateLabel($0, lang: lang).uppercased(with: Locale(identifier: lang == .vi ? "vi_VN" : "en_US")) }
  }

  public static func meta(_ item: Item, lang: Lang, now: Date = .now) -> StoryMetaLine {
    var parts: [String] = []
    if let date = item.publishedDate { parts.append(TodayFormat.ago(date, now: now, lang: lang, short: true)) }
    if let views = ViewCountFormat.full(item.views ?? 0, lang: lang) { parts.append(views) }
    let category = item.category?.trimmingCharacters(in: .whitespacesAndNewlines)
    return StoryMetaLine(
      topic: category.flatMap { $0.isEmpty ? nil : Topic.label($0, lang: lang) },
      topicColor: Topic.color(forCategory: item.category),
      parts: parts)
  }

  // MARK: Headline and summary

  static let titleMarker = try! NSRegularExpression(
    pattern: #"^\s*(?:(?:update[ds]?|breaking(?:\s+news)?|cập\s+nhật|tin\s+nóng)\s*:\s*)+"#,
    options: [.caseInsensitive])

  public static func stripTitleMarker(_ title: String) -> String {
    let range = NSRange(location: 0, length: (title as NSString).length)
    let stripped = titleMarker.stringByReplacingMatches(in: title, range: range, withTemplate: "")
    return stripped.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? title : stripped
  }

  public static func headline(_ item: Item, lang: Lang) -> StoryHeadline? {
    if let own = item.title(in: lang) {
      return StoryHeadline(text: stripTitleMarker(own).trimmingCharacters(in: .whitespacesAndNewlines), isOriginal: false)
    }
    guard lang == .vi, let original = item.title(in: .en) else { return nil }
    return StoryHeadline(
      text: stripTitleMarker(original).trimmingCharacters(in: .whitespacesAndNewlines), isOriginal: true)
  }

  public static func paragraphs(_ text: String?) -> [String] {
    (text ?? "").components(separatedBy: "\n\n")
      .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty }
  }

  public static func summary(_ item: Item, lang: Lang) -> [String] {
    paragraphs(lang == .vi ? item.summaryVi : item.summary)
  }

  public static func summaryText(_ item: Item, lang: Lang) -> String {
    summary(item, lang: lang).joined(separator: " ")
  }

  public static func hasText(_ item: Item, lang: Lang) -> Bool {
    item.title(in: lang) != nil || !summary(item, lang: lang).isEmpty
  }

  // MARK: Videos

  static let videoExtensions: Set<String> = ["mp4", "m4v", "mov", "m3u8"]

  public static func videos(_ item: Item) -> [StoryVideo] {
    var seen = Set<String>()
    return item.media.compactMap { asset in
      guard asset.type == "video", let url = safeURL(asset.url), url.scheme?.lowercased() == "https",
        videoExtensions.contains(url.pathExtension.lowercased()), seen.insert(url.absoluteString).inserted
      else { return nil }
      return StoryVideo(url: url, poster: safeURL(asset.posterUrl))
    }
  }

  // MARK: Viewer and hero

  public static func media(_ item: Item) -> [StoryMedia] {
    let clips = videos(item)
    let posters = Set(clips.compactMap { $0.poster?.absoluteString })
    var seen = Set<String>()
    var pages: [StoryMedia] = []
    func add(picture url: URL?) {
      guard let url, !posters.contains(url.absoluteString), seen.insert(url.absoluteString).inserted else { return }
      pages.append(.picture(url))
    }
    func add(video url: URL?) {
      guard let url, let clip = clips.first(where: { $0.url == url }), seen.insert(url.absoluteString).inserted
      else { return }
      pages.append(.video(clip))
    }
    let hero = safeURL(item.imageUrl)
    if let hero, let clip = clips.first(where: { $0.poster == hero }) {
      add(video: clip.url)
    } else {
      add(picture: hero)
    }
    for asset in item.media {
      switch asset.type {
      case "image": add(picture: safeURL(asset.url))
      case "video": add(video: safeURL(asset.url))
      default: break
      }
    }
    return pages
  }

  public static func startPage(_ media: [StoryMedia], hero: URL?) -> Int {
    guard let hero else { return 0 }
    return media.firstIndex { $0.still == hero } ?? 0
  }

  public static func heroSources(_ item: Item) -> [URL] {
    [safeURL(item.imageUrl)].compactMap { $0 } + videos(item).compactMap(\.poster)
  }

  // MARK: Links and sources

  public static func safeURL(_ value: String?) -> URL? {
    guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty,
      let url = URL(string: value), let scheme = url.scheme?.lowercased(),
      scheme == "http" || scheme == "https", url.host() != nil
    else { return nil }
    return url
  }

  public static func publisherHost(_ url: URL?) -> String? {
    guard var host = url?.host()?.lowercased(), !host.isEmpty else { return nil }
    if host.hasPrefix("www.") { host.removeFirst(4) }
    return host.isEmpty ? nil : host
  }

  /// File hosts. A picture here is credited to the post or the blog, never to the CDN.
  static let imageCDNSuffixes = [
    "twimg.com", "googleapis.com", "googleusercontent.com", "gstatic.com",
    "cloudfront.net", "wp.com", "fbcdn.net", "akamaihd.net", "imgur.com",
    "bwbx.io", "ctfassets.net", "substackcdn.com", "githubassets.com",
    "ytimg.com", "ggpht.com", "cnbcfm.com", "mediacdn.vn",
  ]
  static let imageHostPrefixes = [
    "static.", "images.", "image.", "img.", "cdn.", "cdn-", "media.", "assets.",
    "imageio.", "opengraph.", "platform.", "thumbnails.",
  ]
  /// Republishers. A picture on one of these is credited to the original post.
  static let aggregatorHosts: Set<String> = ["marketbrief.now", "huggingnews.com", "techmeme.com"]

  public static func isImageCDN(_ host: String) -> Bool {
    let host = host.lowercased()
    if imageCDNSuffixes.contains(where: { host == $0 || host.hasSuffix(".\($0)") }) { return true }
    return imageHostPrefixes.contains { host.hasPrefix($0) }
  }

  static func isTwitterCDN(_ host: String) -> Bool {
    host == "twimg.com" || host.hasSuffix(".twimg.com")
  }

  /// `gemini-decision-2` from `gemini-decision-2__key-art.width-1300.png`. Nil when the name is too plain to search for.
  static func pictureSlug(_ url: URL?) -> String? {
    guard let url else { return nil }
    let file = url.deletingPathExtension().lastPathComponent.lowercased()
    let head = file.split(whereSeparator: { $0 == "_" }).first.map(String.init) ?? file
    guard head.count >= 8, head.contains(where: \.isLetter), head.contains("-") || head.contains(where: \.isNumber) else {
      return nil
    }
    return head
  }

  static func isStatusPost(_ url: URL?) -> Bool {
    guard let host = publisherHost(url) else { return false }
    return host == "x.com" || host == "twitter.com"
  }

  /// A picture on a CDN is credited to the account (`x.com/name`), not the CDN host or the status id.
  public static func creditLabel(_ url: URL?) -> String? {
    guard let url, let host = publisherHost(url), !isImageCDN(host), !isAggregator(host) else { return nil }
    let parts = url.path.split(separator: "/").map(String.init)
    if (host == "x.com" || host == "twitter.com"), let name = parts.first, !name.isEmpty {
      return "\(host)/\(name)"
    }
    return host
  }

  public static func imageCredit(_ item: Item) -> String? {
    if let credit = trimmed(item.imageCredit) { return credit }
    return imageCredit(
      picture: safeURL(item.imageUrl), article: safeURL(item.url),
      sources: (sources(item).main + sources(item).more).compactMap(\.url))
  }

  static func isAggregator(_ host: String) -> Bool { aggregatorHosts.contains(host.lowercased()) }

  static func isContentHost(_ host: String?) -> Bool {
    guard let host else { return false }
    return !isImageCDN(host) && !isAggregator(host)
  }

  /// A 15–22 digit id in the file URL that is also a status id.
  static func statusCredit(picture: URL?, sources: [URL]) -> String? {
    guard let picture else { return nil }
    let ids = Set(picture.absoluteString.matches(of: /\d{15,22}/).map(\.output))
    guard !ids.isEmpty else { return nil }
    let matched = sources.first { url in
      let parts = url.path.split(separator: "/").map(String.init)
      guard let index = parts.firstIndex(of: "status"), parts.indices.contains(index + 1) else { return false }
      return ids.contains(Substring(parts[index + 1]))
    }
    return creditLabel(matched)
  }

  static func looksLikeTweetFile(_ picture: URL?, host: String?) -> Bool {
    if let host, isTwitterCDN(host) { return true }
    guard let picture else { return false }
    let path = picture.path
    return path.contains("/story-media/") || path.contains("/card_img/")
  }

  /// The picture's credit. A file host or an aggregator card is credited to the post, never to the CDN.
  public static func imageCredit(picture: URL?, article: URL?, sources: [URL]) -> String? {
    let pictureHost = publisherHost(picture)
    let articleHost = publisherHost(article)
    let needsPost = pictureHost.map { isImageCDN($0) || isAggregator($0) } ?? true
    if !needsPost { return pictureHost }
    if let posted = statusCredit(picture: picture, sources: sources) { return posted }
    let twitter =
      looksLikeTweetFile(picture, host: pictureHost) || articleHost.map(isTwitterCDN) == true
    if twitter {
      let post = sources.first(where: isStatusPost) ?? (isStatusPost(article) ? article : nil)
      if let post, let label = creditLabel(post) { return label }
    }
    if let slug = pictureSlug(picture) {
      let blog = sources.first { url in
        guard let host = publisherHost(url), isContentHost(host), !isStatusPost(url) else { return false }
        return url.path.lowercased().contains(slug)
      }
      if let blog, let label = creditLabel(blog) { return label }
    }
    if isContentHost(articleHost) { return articleHost }
    let other = sources.first { url in isContentHost(publisherHost(url)) }
    if let other, let label = creditLabel(other) { return label }
    return nil
  }

  public static func byline(_ item: Item, lang: Lang) -> String? {
    let articleURL = safeURL(item.url)
    let host = publisherHost(articleURL)
    let author = item.sources.first {
      $0.kind == "source" && trimmed($0.author) != nil && articleURL != nil && safeURL($0.url) == articleURL
    }.flatMap { trimmed($0.author) }
    let prefix = lang == .vi ? "Từ" : (author != nil && host != nil && author != host ? "By" : "From")
    if let author, let host, author != host { return "\(prefix) \(author) · \(host)" }
    if let name = author ?? host { return "\(prefix) \(name)" }
    return nil
  }

  static func trimmed(_ value: String?) -> String? {
    guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
    return value
  }

  static let socialHosts: Set<String> = ["x.com", "twitter.com", "threads.net"]

  static func hasContent(_ source: Source) -> Bool {
    trimmed(source.author) != nil || (source.postedAt ?? 0) != 0 || trimmed(source.quote) != nil
      || safeURL(source.url) != nil
  }

  static func name(_ source: Source) -> String? {
    let host = publisherHost(safeURL(source.url))
    if let author = trimmed(source.author) {
      let social = host.map { socialHosts.contains($0) } ?? false
      return social && !author.hasPrefix("@") && !author.contains(where: \.isWhitespace) ? "@\(author)" : author
    }
    return host
  }

  static func row(_ source: Source, label: String, id: String) -> StorySourceRow {
    let url = safeURL(source.url)
    return StorySourceRow(
      id: id, kind: source.kind, label: label, host: publisherHost(url), quote: trimmed(source.quote), url: url)
  }

  public static func sources(_ item: Item) -> (main: [StorySourceRow], more: [StorySourceRow]) {
    var main: [StorySourceRow] = []
    var seen = Set<String>()
    func add(_ source: Source, id: String) {
      guard let label = name(source) else { return }
      let key = safeURL(source.url)?.absoluteString ?? "name:\(label)"
      guard seen.insert(key).inserted else { return }
      main.append(row(source, label: label, id: id))
    }
    let rows = item.sources.filter(hasContent)
    if let articleURL = safeURL(item.url) {
      let articleRow = rows.first { $0.kind == "source" && safeURL($0.url) == articleURL }
      add(articleRow ?? Source(kind: "source", author: nil, postedAt: nil, quote: nil, url: item.url), id: StorySourceRow.originalID)
    }
    for (index, source) in rows.enumerated() where source.kind == "source" { add(source, id: "source-\(index)") }
    let more = rows.enumerated().filter { $0.element.kind != "source" }.map { index, source in
      row(source, label: name(source) ?? source.kind.capitalized, id: "more-\(index)")
    }
    return (main, more)
  }
}

public enum StoryShare {
  public static let origin = "https://aidr.today"

  public static func page(_ item: Item, lang: Lang) -> URL {
    let id8 = String(item.id.prefix(8))
    return URL(string: "\(origin)/\(id8)?lang=\(lang.rawValue)") ?? URL(string: origin)!
  }

  public static func link(_ item: Item, lang: Lang, slot: String) -> URL {
    link(id: item.id, lang: lang, slot: slot)
  }

  public static func link(id: String, lang: Lang, slot: String) -> URL {
    let id8 = String(id.prefix(8))
    let query = "lang=\(lang.rawValue)&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=\(slot)-\(id8)"
    return URL(string: "\(origin)/\(id8)?\(query)") ?? URL(string: origin)!
  }

  public static func copyText(_ item: Item, lang: Lang) -> String {
    let title = StoryDetail.headline(item, lang: lang)?.text ?? item.title
    let url = link(item, lang: lang, slot: "aidr").absoluteString
    let summary = StoryDetail.summaryText(item, lang: lang)
    return summary.isEmpty ? "\(title)\n\(url)" : "\(title)\n\nAI;DR: \(summary)\n\n\(url)"
  }
}
