import Foundation

/// Numbers and chips for the Search tab's header, computed from the results.
public enum SearchInsights {
  public struct Counts: Equatable, Sendable {
    /// Results whose day is the feed's newest day.
    public let today: Int
    public let total: Int
    /// Days of the feed that hold at least one result.
    public let days: Int

    public init(today: Int, total: Int, days: Int) {
      self.today = today
      self.total = total
      self.days = days
    }
  }

  public static func counts(results: [Item], feed: Feed) -> Counts {
    let newest = Set(feed.days.first?.items.map(\.id) ?? [])
    let ids = Set(results.map(\.id))
    let days = feed.days.filter { day in day.items.contains { ids.contains($0.id) } }.count
    return Counts(today: results.filter { newest.contains($0.id) }.count, total: results.count, days: days)
  }

  /// "4 stories today · 23 in 3 days"; "23 stories in 3 days" when none is from
  /// the newest day; "4 stories today" when everything is.
  public static func countLine(_ counts: Counts, lang: Lang) -> String {
    let vi = lang == .vi
    let story = vi ? "tin" : (counts.total == 1 ? "story" : "stories")
    if counts.today == counts.total {
      return vi ? "\(counts.total) tin hôm nay" : "\(counts.total) \(story) today"
    }
    let span = vi ? "trong \(counts.days) ngày" : "in \(counts.days) \(counts.days == 1 ? "day" : "days")"
    if counts.today == 0 { return "\(counts.total) \(story) \(span)" }
    return vi
      ? "\(counts.today) tin hôm nay · \(counts.total) \(span)"
      : "\(counts.today) \(counts.today == 1 ? "story" : "stories") today · \(counts.total) \(span)"
  }

  /// The tags that most results share, not counting the query itself: the
  /// busiest first, then alphabetical. Each comes back as typed in the feed.
  public static func related(results: [Item], query: String, limit: Int = 4) -> [String] {
    let own = key(query)
    var counts: [String: (name: String, count: Int)] = [:]
    for item in results {
      var seen = Set<String>()
      for tag in item.tags {
        let k = key(tag)
        guard !k.isEmpty, k != own, seen.insert(k).inserted else { continue }
        counts[k, default: (tag, 0)].count += 1
      }
    }
    return counts.values
      .sorted { $0.count != $1.count ? $0.count > $1.count : $0.name.lowercased() < $1.name.lowercased() }
      .prefix(limit).map(\.name)
  }

  private static func key(_ text: String) -> String {
    text.trimmingCharacters(in: CharacterSet(charactersIn: "#").union(.whitespacesAndNewlines)).lowercased()
  }
}
