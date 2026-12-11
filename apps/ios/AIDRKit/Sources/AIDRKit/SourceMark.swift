import Foundation

/// A publisher's mark: its own icon, bundled in the app for the busiest
/// hosts, or the first letter of its name on a tint for every other host.
/// The view always draws it beside the name (DESIGN.md §4, Source marks).
public struct SourceMark: Equatable, Hashable, Sendable, Identifiable {
  /// The registry key ("hn"), or the host for a letter tile.
  public let id: String
  /// "Hacker News", or the bare host ("example.com") for a host the app does not know.
  public let name: String
  /// The image set in the app's asset catalog ("mark-hn"). Nil draws the letter tile.
  public let asset: String?

  public init(id: String, name: String, asset: String?) {
    self.id = id
    self.name = name
    self.asset = asset
  }

  /// The letter tile's letter: the name's first letter or digit, upper case.
  public var letter: String {
    let first = name.first { $0.isLetter || $0.isNumber }
    return first.map { String($0).uppercased() } ?? "?"
  }

  /// The letter tile's ink, from the palette by a stable hash of the id, so a
  /// host has the same tile on every launch and every screen.
  public var tint: TopicColor { Topic.color(forTag: id) }
}

/// Which hosts have a bundled mark, and the name each one goes by.
public enum SourceMarks {
  struct Entry: Sendable {
    let key: String
    let name: String
    /// Matched exactly or as a dot-bounded suffix: "blog.github.com" is GitHub.
    let hosts: [String]

    init(_ key: String, _ name: String, _ hosts: [String]) {
      self.key = key
      self.name = name
      self.hosts = hosts
    }
  }

  /// The 32 busiest publishers of the 3-day feed (story links and source rows
  /// together), measured 2026-12-11. More specific hosts come first.
  static let entries: [Entry] = [
    Entry("techmeme", "Techmeme", ["techmeme.com"]),
    Entry("marketbrief", "MarketBrief", ["marketbrief.now"]),
    Entry("huggingnews", "HuggingNews", ["huggingnews.com"]),
    Entry("huggingface", "Hugging Face", ["huggingface.co"]),
    Entry("arxiv", "arXiv", ["arxiv.org"]),
    Entry("thedecoder", "The Decoder", ["the-decoder.com"]),
    Entry("genk", "GenK", ["genk.vn"]),
    Entry("aws", "AWS", ["aws.amazon.com"]),
    Entry("simonwillison", "Simon Willison", ["simonwillison.net"]),
    Entry("deepmind", "Google DeepMind", ["deepmind.google", "deepmind.com"]),
    Entry("google", "Google", ["blog.google", "googleblog.com", "research.google", "ai.google", "google.com"]),
    Entry("openai", "OpenAI", ["openai.com"]),
    Entry("wired", "WIRED", ["wired.com"]),
    Entry("theverge", "The Verge", ["theverge.com"]),
    Entry("latentspace", "Latent Space", ["latent.space"]),
    Entry("marktechpost", "MarkTechPost", ["marktechpost.com"]),
    Entry("mitnews", "MIT News", ["news.mit.edu"]),
    Entry("nvidia", "NVIDIA", ["nvidia.com"]),
    Entry("x", "X", ["x.com", "twitter.com"]),
    Entry("github", "GitHub", ["github.com", "github.blog"]),
    Entry("techreview", "MIT Technology Review", ["technologyreview.com"]),
    Entry("techcrunch", "TechCrunch", ["techcrunch.com"]),
    Entry("apple", "Apple", ["apple.com"]),
    Entry("anthropic", "Anthropic", ["anthropic.com"]),
    Entry("hn", "Hacker News", ["news.ycombinator.com"]),
    Entry("arstechnica", "Ars Technica", ["arstechnica.com"]),
    Entry("reuters", "Reuters", ["reuters.com"]),
    Entry("nature", "Nature", ["nature.com"]),
    Entry("ai2", "Ai2", ["allenai.org"]),
    Entry("lobsters", "Lobsters", ["lobste.rs"]),
    Entry("bluesky", "Bluesky", ["bsky.app"]),
    Entry("interconnects", "Interconnects", ["interconnects.ai"]),
  ]

  /// Keys whose official icon is in the asset catalog as `mark-<key>`.
  /// Simon Willison and Ars Technica publish no icon large enough, so they keep the letter tile.
  static let bundled: Set<String> = Set(entries.map(\.key)).subtracting(["simonwillison", "arstechnica"])

  /// "techmeme.com" for "WWW.Techmeme.com".
  static func normalize(_ host: String) -> String {
    let lower = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    return lower.hasPrefix("www.") ? String(lower.dropFirst(4)) : lower
  }

  static func entry(for host: String) -> Entry? {
    let host = normalize(host)
    guard !host.isEmpty else { return nil }
    return entries.first { entry in
      entry.hosts.contains { host == $0 || host.hasSuffix(".\($0)") }
    }
  }

  /// The mark for a host. Nil only for an empty host.
  public static func mark(host: String?) -> SourceMark? {
    guard let host, !normalize(host).isEmpty else { return nil }
    if let entry = entry(for: host) {
      return SourceMark(
        id: entry.key, name: entry.name, asset: bundled.contains(entry.key) ? "mark-\(entry.key)" : nil)
    }
    let bare = normalize(host)
    return SourceMark(id: bare, name: bare, asset: nil)
  }

  /// The mark of a link's host.
  public static func mark(url: String?) -> SourceMark? {
    mark(host: url.flatMap { TodayFormat.host($0) })
  }

  /// Up to `limit` different marks among the story's sources, the article's
  /// publisher first: the stack on the sources capsule.
  public static func stack(_ item: Item, limit: Int = 3) -> [SourceMark] {
    let rows = StoryDetail.sources(item)
    var seen = Set<String>()
    var out: [SourceMark] = []
    for row in rows.main + rows.more {
      guard let mark = mark(host: row.host), seen.insert(mark.id).inserted else { continue }
      out.append(mark)
      if out.count == limit { break }
    }
    return out
  }

  /// The publishers whose marks the app bundles, for the credit line in About.
  public static var credits: [String] {
    entries.filter { bundled.contains($0.key) }.map(\.name)
      .sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
  }
}
