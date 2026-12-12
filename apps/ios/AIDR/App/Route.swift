import AIDRKit
import Foundation

/// Every screen a NavigationStack can push. Feature folders own the views;
/// RouteDestination maps each case to one.
enum Route: Hashable {
  case story(id: String)
  /// A story a tapped notification opened: the same screen, counted as the
  /// notification surface.
  case notifiedStory(id: String)
  /// YYYY-MM-DD
  case day(date: String)
  /// ISO week, e.g. 2026-W48
  case week(id: String)
  /// The paper of the day of YYYY-MM-DD; nil is the newest pick.
  case paper(date: String?)
  /// One paper of the catalog (trending or recent Daily Papers).
  case paperListing(PaperListing)
  /// The model releases of the last 14 days.
  case models
}
