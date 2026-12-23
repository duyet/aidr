import Foundation

public enum SiteLink: Equatable, Sendable {
  case home
  case story(id: String)
  case day(date: String)
  case week(id: String)
  case papers(date: String?)
  case models
  /// The widget's own links are in `WidgetLink`.
  case timeline(TodayTimeline)
}

public extension SiteLink {
  init?(_ url: URL) {
    if url.scheme?.lowercased() == "aidr" {
      guard let link = Self.widgetLink(url) else { return nil }
      self = link
      return
    }
    guard url.scheme?.lowercased() == "https",
      let host = url.host(percentEncoded: false)?.lowercased(),
      host == "aidr.today" || host == "www.aidr.today"
    else { return nil }

    let parts = Self.pathParts(url)
    switch parts.first {
    case nil:
      self = .home
    case "date":
      guard parts.count == 2, let date = Self.calendarDay(parts[1]) else { return nil }
      self = .day(date: date)
    case "week":
      guard parts.count == 2, let id = Self.weekID(parts[1]) else { return nil }
      self = .week(id: id)
    case "papers":
      switch parts.count {
      case 1:
        self = .papers(date: nil)
      case 2:
        guard let date = Self.calendarDay(parts[1]) else { return nil }
        self = .papers(date: date)
      case 3 where parts[1] == "p":
        // A paper URL has no PaperListing, so the papers screen is the landing.
        self = .papers(date: nil)
      default:
        return nil
      }
    case "models":
      // The web key is source/org/name, not this app's model release id.
      self = .models
    default:
      guard parts.count == 1, let id = Self.storyID(parts[0]) else { return nil }
      self = .story(id: id)
    }
  }

  /// The widget scheme only (`WidgetLink`). https links stay on the paths above, including a
  /// timeline query on the home page.
  private static func widgetLink(_ url: URL) -> SiteLink? {
    let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
    func value(_ name: String) -> String? { query?.first { $0.name == name }?.value }
    switch url.host(percentEncoded: false)?.lowercased() {
    case "today":
      return value("timeline").flatMap { TodayTimeline(rawValue: $0.lowercased()) }.map { .timeline($0) }
    case "story":
      // The whole id, which the app's own rows use. A site path carries only its first 8 characters.
      guard let id = value("id"), let short = storyID(id), id.hasPrefix(short) else { return nil }
      return .story(id: id)
    case "paper":
      return value("date").flatMap(calendarDay).map { .papers(date: $0) }
    default:
      return nil
    }
  }

  private static func pathParts(_ url: URL) -> [String] {
    var path = url.path(percentEncoded: false)
    if path.count > 1 {
      while path.hasSuffix("/") { path.removeLast() }
    }
    return path.split(separator: "/", omittingEmptySubsequences: true).map { String($0) }
  }

  private static func calendarDay(_ value: String) -> String? {
    let parts = value.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3,
      parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
      parts.allSatisfy({ $0.allSatisfy(isDigit) })
    else { return nil }
    return value
  }

  private static func weekID(_ value: String) -> String? {
    let parts = value.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 2, parts[0].count == 4, parts[0].allSatisfy(isDigit) else { return nil }
    let week = parts[1]
    guard week.count == 3, let marker = week.first, marker == "W" || marker == "w" else { return nil }
    let number = week.dropFirst()
    guard number.allSatisfy(isDigit) else { return nil }
    // The site publishes an uppercase W. A lowercase w is the same week.
    return "\(parts[0])-W\(number)"
  }

  private static func storyID(_ segment: String) -> String? {
    let hex: Substring
    if let dash = segment.lastIndex(of: "-") {
      let suffix = segment[segment.index(after: dash)...]
      guard (8...64).contains(suffix.count), suffix.allSatisfy(isLowerHex) else { return nil }
      hex = suffix
    } else {
      guard (8...64).contains(segment.count), segment.allSatisfy(isLowerHex) else { return nil }
      hex = Substring(segment)
    }
    // Canonical story paths use the first 8 hex characters.
    return String(hex.prefix(8))
  }

  private static func isDigit(_ character: Character) -> Bool {
    guard let ascii = character.asciiValue else { return false }
    return ascii >= 48 && ascii <= 57
  }

  private static func isLowerHex(_ character: Character) -> Bool {
    guard let ascii = character.asciiValue else { return false }
    return isDigit(character) || (ascii >= 97 && ascii <= 102)
  }
}
