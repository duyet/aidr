import AIDRKit
import SwiftUI

/// The screen a story is opened from, for `story_open`. Each tab root sets it;
/// a notification's story (`Route.notifiedStory`) and Today's search override it.
private struct StorySurfaceKey: EnvironmentKey {
  static let defaultValue = AnalyticsEvent.Surface.today
}

extension EnvironmentValues {
  var storySurface: AnalyticsEvent.Surface {
    get { self[StorySurfaceKey.self] }
    set { self[StorySurfaceKey.self] = newValue }
  }
}

/// One line at each UI action.
func track(_ event: AnalyticsEvent) { AnalyticsClient.shared.track(event) }
