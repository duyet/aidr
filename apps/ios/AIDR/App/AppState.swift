import Observation

@MainActor
@Observable
final class AppState {
  var showOnboarding: Bool
  var showSettings = false
  var onDarkArtwork = false
  var briefChromeHidden = false
  var feedPageOpen = false
  var storyIDs: [String] = []
  var searchRequest: SearchRequest?
  var storyRequest: String?
  var routeRequest: Route?

  init(showOnboarding: Bool = false) {
    self.showOnboarding = showOnboarding
  }
}
