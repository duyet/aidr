import Foundation

/// The date range label of a week.
public enum ArchiveWeekStrip {
  /// "Tuần 48 · 23–29/11" / "Week 48 · Nov 23–29".
  public static func label(_ week: String, lang: Lang) -> String? {
    guard let dates = ArchiveCalendar.weekDates(week) else { return nil }
    let s = dates[0].split(separator: "-").compactMap { Int($0) }
    let e = dates[6].split(separator: "-").compactMap { Int($0) }
    guard s.count == 3, e.count == 3, let number = Int(ArchiveCalendar.weekNumber(week).dropFirst()) else {
      return nil
    }
    if lang == .vi {
      let range = s[1] == e[1] ? "\(s[2])–\(e[2])/\(e[1])" : "\(s[2])/\(s[1])–\(e[2])/\(e[1])"
      return "Tuần \(number) · \(range)"
    }
    let start = ArchiveCalendar.monthShortEn[s[1] - 1]
    let end = ArchiveCalendar.monthShortEn[e[1] - 1]
    let range = s[1] == e[1] ? "\(start) \(s[2])–\(e[2])" : "\(start) \(s[2]) – \(end) \(e[2])"
    return "Week \(number) · \(range)"
  }
}

/// One card of a day's highlights: a digest bullet or a top ranked story.
public struct ArchiveHighlight: Equatable, Sendable, Identifiable {
  public var text: String
  /// The story's 8-character id, when there is one to open.
  public var storyId: String?
  public var category: String?
  /// The publisher host.
  public var host: String?
  public var id: String

  public init(text: String, storyId: String?, category: String? = nil, host: String? = nil, id: String) {
    self.text = text
    self.storyId = storyId
    self.category = category
    self.host = host
    self.id = id
  }
}

/// What the calendar shows for a selected day.
public enum ArchiveHighlights {
  public static let limit = 7

  /// The digest bullets in their order, then the top ranked stories the digest
  /// did not cite, one card per story, at most `limit`. A bullet takes its
  /// topic and publisher from the ranked line of the story it cites.
  public static func pick(_ day: ArchiveDay, limit: Int = ArchiveHighlights.limit) -> [ArchiveHighlight] {
    var ranked: [String: ArchiveRankedStory] = [:]
    for story in day.stories where ranked[story.storyId] == nil { ranked[story.storyId] = story }
    var seen: Set<String> = []
    var out: [ArchiveHighlight] = []
    for bullet in day.digest where out.count < limit {
      if let id = bullet.storyId {
        if seen.contains(id) { continue }
        seen.insert(id)
      }
      let line = bullet.storyId.flatMap { ranked[$0] }
      out.append(
        ArchiveHighlight(
          text: bullet.text, storyId: bullet.storyId, category: line?.category, host: line?.host,
          id: bullet.storyId ?? "digest-\(bullet.rank)"))
    }
    for story in day.stories.sorted(by: { $0.rank < $1.rank }) where out.count < limit {
      if seen.contains(story.storyId) { continue }
      seen.insert(story.storyId)
      out.append(
        ArchiveHighlight(
          text: story.title, storyId: story.storyId, category: story.category, host: story.host,
          id: story.storyId))
    }
    return out
  }
}

/// The pictures of a weekly edition's banner.
public enum ArchiveCollage {
  /// The top stories in `lang` that have a picture, in rank order, one per
  /// picture, at most `limit`.
  public static func pick(_ edition: ArchiveWeekEdition, lang: Lang, limit: Int = 5) -> [ArchiveWeekStory] {
    var seen: Set<String> = []
    var out: [ArchiveWeekStory] = []
    for story in edition.stories(in: lang) where out.count < limit {
      guard let image = ArchiveWeekEdition.clean(story.imageUrl), !seen.contains(image) else { continue }
      seen.insert(image)
      out.append(story)
    }
    return out
  }
}
