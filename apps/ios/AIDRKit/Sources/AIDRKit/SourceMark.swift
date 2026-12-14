import Foundation

public struct SourceMark: Equatable, Hashable, Sendable, Identifiable {
  public let id: String
  public let name: String
  public let asset: String?

  public init(id: String, name: String, asset: String?) {
    self.id = id
    self.name = name
    self.asset = asset
  }

  public var letter: String {
    let first = name.first { $0.isLetter || $0.isNumber }
    return first.map { String($0).uppercased() } ?? "?"
  }

  public var tint: TopicColor { Topic.color(forTag: id) }
}

public enum SourceMarks {
  struct Entry: Sendable {
    let key: String
    let name: String
    let hosts: [String]

    init(_ key: String, _ name: String, _ hosts: [String]) {
      self.key = key
      self.name = name
      self.hosts = hosts
    }
  }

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
    Entry("anyrouter", "AnyRouter", ["anyrouter.dev", "anyr.dev"]),
    Entry("hn", "Hacker News", ["news.ycombinator.com"]),
    Entry("arstechnica", "Ars Technica", ["arstechnica.com"]),
    Entry("reuters", "Reuters", ["reuters.com"]),
    Entry("nature", "Nature", ["nature.com"]),
    Entry("ai2", "Ai2", ["allenai.org"]),
    Entry("lobsters", "Lobsters", ["lobste.rs"]),
    Entry("bluesky", "Bluesky", ["bsky.app"]),
    Entry("interconnects", "Interconnects", ["interconnects.ai"]),
  ]

  static let bundled: Set<String> = Set(entries.map(\.key)).subtracting(["simonwillison", "arstechnica"])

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

  public static func mark(host: String?) -> SourceMark? {
    guard let host, !normalize(host).isEmpty else { return nil }
    if let entry = entry(for: host) {
      return SourceMark(
        id: entry.key, name: entry.name, asset: bundled.contains(entry.key) ? "mark-\(entry.key)" : nil)
    }
    let bare = normalize(host)
    return SourceMark(id: bare, name: bare, asset: nil)
  }

  public static func mark(url: String?) -> SourceMark? {
    mark(host: url.flatMap { TodayFormat.host($0) })
  }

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

  public static var credits: [String] {
    entries.filter { bundled.contains($0.key) }.map(\.name)
      .sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
  }
}
