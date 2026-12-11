import Observation

/// App-wide UI state that outlives a preference rebuild of the tab tree.
@MainActor
@Observable
final class AppState {
  /// The first-launch setup covers the tabs. RootHost clears it when the
  /// reader finishes or skips.
  var showOnboarding: Bool
  /// Set to show the Customize/Settings sheet from anywhere.
  var showSettings = false
  /// The Feed tab is showing a story or video page, which forces the dark
  /// scheme on the window. The tab bar draws dark then, and a tint resolved
  /// from the reader's palette can come out dark on it.
  var onDarkArtwork = false
  /// The video page is showing only the picture. The tab bar and the brief
  /// progress hide with it. A second tap puts them back.
  var briefChromeHidden = false
  /// The Feed tab has a story or another page pushed over its pager. The tab
  /// bar is pinned on the pager only; over a story it tucks away on scroll.
  var feedPageOpen = false
  /// The list the open story belongs to, in reading order. A sideways swipe
  /// moves to the next or previous id.
  var storyIDs: [String] = []
  /// A hashtag or keyword to search for, set from any tab. RootView moves to
  /// the Search tab, shows the results and clears it.
  var searchRequest: SearchRequest?
  /// The story a tapped notification asked for, set by RootHost as it closes
  /// whatever is presented. RootView moves to Today, which pushes it, and clears it.
  var storyRequest: String?
  /// A screen to open on Today, set from Settings > Interests as it closes the
  /// sheet. RootView moves to Today; TodayView pushes it and clears it.
  var routeRequest: Route?

  init(showOnboarding: Bool = false) {
    self.showOnboarding = showOnboarding
  }
}
