import AIDRKit
import Foundation

enum Route: Hashable {
  case story(id: String)
  case notifiedStory(id: String)
  case day(date: String)
  case week(id: String)
  case paper(date: String?)
  case paperListing(PaperListing)
  case search(query: String)
  case models
  /// One release of that list, by its id ("2026-12-03:org/family").
  case modelRelease(id: String)
}
