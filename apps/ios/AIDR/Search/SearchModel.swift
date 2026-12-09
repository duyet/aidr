import Foundation
import Observation

/// The Search tab's query. RootView owns it, so a hashtag tapped on any tab
/// can fill the field before the tab has been shown.
@MainActor
@Observable
final class SearchModel {
  var query = ""
  /// Counts `open` calls, so the tab opens the search field again for the same text.
  private(set) var token = 0

  /// A tapped hashtag or keyword: the Search tab shows the results for `query`.
  func open(_ query: String) {
    self.query = query
    token += 1
  }
}
