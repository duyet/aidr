import AIDRKit
import Foundation

enum Route: Hashable {
  case story(id: String)
  case notifiedStory(id: String)
  case day(date: String)
  case week(id: String)
  case paper(date: String?)
  case paperListing(PaperListing)
  case models
}
