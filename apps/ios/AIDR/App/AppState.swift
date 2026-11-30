import Observation

/// App-wide UI state that outlives a preference rebuild of the tab tree.
@MainActor
@Observable
final class AppState {
  /// Set to show the Customize/Settings sheet from anywhere.
  var showSettings = false
  /// The AI;DR tab is showing a story or video page, which forces the dark
  /// scheme on the window. The tab bar draws dark then, and a tint resolved
  /// from the reader's palette can come out dark on it.
  var onDarkArtwork = false
  /// The list the open story belongs to, in reading order. A sideways swipe
  /// moves to the next or previous id.
  var storyIDs: [String] = []
}
