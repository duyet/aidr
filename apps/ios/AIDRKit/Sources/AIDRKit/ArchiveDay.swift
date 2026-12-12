import Foundation

public struct ArchiveDigestBullet: Equatable, Sendable, Identifiable {
  public var rank: Int
  public var text: String
  public var storyId: String?

  public var id: Int { rank }

  public init(rank: Int, text: String, storyId: String? = nil) {
    self.rank = rank
    self.text = text
    self.storyId = storyId
  }
}

public struct ArchiveRankedStory: Equatable, Sendable, Identifiable {
  public var rank: Int
  public var title: String
  public var storyId: String
  public var category: String?
  public var host: String?
  public var summary: String?

  public var id: Int { rank }

  public init(
    rank: Int, title: String, storyId: String, category: String? = nil, host: String? = nil,
    summary: String? = nil
  ) {
    self.rank = rank
    self.title = title
    self.storyId = storyId
    self.category = category
    self.host = host
    self.summary = summary
  }
}

public struct ArchiveDay: Equatable, Sendable {
  public var date: String
  public var lang: Lang
  public var digest: [ArchiveDigestBullet]
  public var stories: [ArchiveRankedStory]
  public var listed: Int
  public var moreCount: Int

  public var total: Int { listed + moreCount }

  public var lead: ArchiveRankedStory? { stories.first { $0.rank == 1 } }

  public init(
    date: String, lang: Lang, digest: [ArchiveDigestBullet], stories: [ArchiveRankedStory], listed: Int,
    moreCount: Int
  ) {
    self.date = date
    self.lang = lang
    self.digest = digest
    self.stories = stories
    self.listed = listed
    self.moreCount = moreCount
  }
}

extension ArchiveDay {
  static let rankedPattern = try! NSRegularExpression(
    pattern: #"^(\d+)\. \[(.+)\]\((https://[^)\s]+)\)(?: — (.+))?$"#)
  static let bulletPattern = try! NSRegularExpression(
    pattern: #"^- (.+?)(?: \(\[(?:story|tin)\]\((https://[^)\s]+)\)\))?$"#)
  static let morePattern = try! NSRegularExpression(
    pattern: #"^(?:Còn (\d+) tin khác|(\d+) more stor(?:y|ies))"#)
  static let linkPattern = try! NSRegularExpression(
    pattern: #"^https://[^/]+/([0-9a-f]{8,64})(?:\?lang=(en|vi))?"#)
  static let escapePattern = try! NSRegularExpression(pattern: #"\\([!-/:-@\[-`{-~])"#)

  static func groups(_ regex: NSRegularExpression, _ text: String) -> [String]? {
    let ns = text as NSString
    guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else {
      return nil
    }
    return (1..<match.numberOfRanges).map { index in
      let range = match.range(at: index)
      return range.location == NSNotFound ? "" : ns.substring(with: range)
    }
  }

  static func unescape(_ text: String) -> String {
    escapePattern.stringByReplacingMatches(
      in: text, range: NSRange(location: 0, length: (text as NSString).length), withTemplate: "$1")
  }

  static func link(_ url: String) -> (id: String, lang: String)? {
    guard let g = groups(linkPattern, url) else { return nil }
    return (String(g[0].prefix(8)), g[1])
  }

  public static func parse(markdown: String, date: String, lang: Lang) -> ArchiveDay {
    var digest: [ArchiveDigestBullet] = []
    var stories: [ArchiveRankedStory] = []
    var listed = 0
    var more = 0
    var inDigest = false
    var open: Int?  // index in `stories` of the last ranked line, for its summary

    for raw in markdown.split(separator: "\n", omittingEmptySubsequences: false) {
      let line = String(raw)
      if line.hasPrefix("## ") {
        inDigest = line.dropFirst(3).trimmingCharacters(in: .whitespaces) == "AI;DR"
        open = nil
        continue
      }
      if line.hasPrefix("   ") {
        let extra = line.trimmingCharacters(in: .whitespaces)
        if let index = open, !extra.isEmpty {
          let joined = [stories[index].summary, unescape(extra)].compactMap { $0 }.joined(separator: " ")
          stories[index].summary = joined
        }
        continue
      }
      if let g = groups(rankedPattern, line) {
        open = nil
        listed += 1
        let info = link(g[2])
        if lang == .vi && info?.lang == "en" { continue }
        guard let info, let rank = Int(g[0]) else { continue }
        var category: String?
        var host: String?
        if !g[3].isEmpty {
          let parts = g[3].components(separatedBy: " · ")
          if parts.count >= 2 {
            category = parts.first
            host = parts.last
          } else if g[3].contains(".") {
            host = g[3]
          } else {
            category = g[3]
          }
        }
        stories.append(
          ArchiveRankedStory(
            rank: rank, title: unescape(g[1]), storyId: info.id, category: category, host: host))
        open = stories.count - 1
        continue
      }
      if inDigest, line.hasPrefix("- "), let g = groups(bulletPattern, line) {
        let info = g[1].isEmpty ? nil : link(g[1])
        if lang == .vi && info?.lang == "en" { continue }
        let text = unescape(g[0])
        if lang == .vi && !Digest.looksVietnamese(text) { continue }
        digest.append(ArchiveDigestBullet(rank: digest.count + 1, text: text, storyId: info?.id))
        continue
      }
      if let g = groups(morePattern, line) {
        more = Int(g[0].isEmpty ? g[1] : g[0]) ?? more
      }
    }
    if lang == .vi && digest.count < Digest.displayMin { digest = [] }
    return ArchiveDay(date: date, lang: lang, digest: digest, stories: stories, listed: listed, moreCount: more)
  }
}

public struct ArchiveDaySummary: Equatable, Sendable, Identifiable {
  public var date: String
  public var count: Int
  public var leadId: String?
  public var leadTitle: String?
  public var leadImageUrl: String?
  public var tags: [String]

  public var id: String { date }

  public init(day: ArchiveDay) {
    date = day.date
    count = day.total
    leadId = day.lead?.storyId
    leadTitle = day.lead?.title
    leadImageUrl = nil
    tags = []
  }

  public init(
    date: String, count: Int, leadId: String? = nil, leadTitle: String? = nil, leadImageUrl: String? = nil,
    tags: [String] = []
  ) {
    self.date = date
    self.count = count
    self.leadId = leadId
    self.leadTitle = leadTitle
    self.leadImageUrl = leadImageUrl
    self.tags = tags
  }
}
