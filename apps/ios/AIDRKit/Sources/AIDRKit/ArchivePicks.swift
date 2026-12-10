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

/// The pictures of a weekly edition's page, banner and cards together, so
/// that none is on screen twice.
public enum ArchiveCollage {
  public struct Pictures: Equatable, Sendable {
    /// The stories whose pictures make the banner, the large one first.
    public var cover: [ArchiveWeekStory]
    /// The item ids of the cards that leave their picture out.
    public var hiddenCards: Set<String>
  }

  /// The banner takes the top pictures in `lang`, in rank order, one per
  /// picture, at most `limit`, never the first card's: that card sits right
  /// under it. When the first card's is the week's only picture, the banner
  /// keeps it and the card leaves it out. A later card also leaves out a
  /// picture an earlier card already shows.
  public static func pick(_ edition: ArchiveWeekEdition, lang: Lang, limit: Int = 5) -> Pictures {
    let stories = edition.stories(in: lang)
    let first = stories.first.flatMap { ArchiveWeekEdition.clean($0.imageUrl) }
    var carded: Set<String> = []
    var hidden: Set<String> = []
    var covered: Set<String> = []
    var cover: [ArchiveWeekStory] = []
    for story in stories {
      guard let image = ArchiveWeekEdition.clean(story.imageUrl) else { continue }
      if !carded.insert(image).inserted { hidden.insert(story.itemId) }
      if cover.count < limit, image != first, covered.insert(image).inserted { cover.append(story) }
    }
    if cover.isEmpty, first != nil, limit > 0, let lead = stories.first {
      cover = [lead]
      hidden.insert(lead.itemId)
    }
    return Pictures(cover: cover, hiddenCards: hidden)
  }
}
