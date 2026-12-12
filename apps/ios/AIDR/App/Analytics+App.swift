import AIDRKit
import SwiftUI

private struct StorySurfaceKey: EnvironmentKey {
  static let defaultValue = AnalyticsEvent.Surface.today
}

extension EnvironmentValues {
  var storySurface: AnalyticsEvent.Surface {
    get { self[StorySurfaceKey.self] }
    set { self[StorySurfaceKey.self] = newValue }
  }
}

func track(_ event: AnalyticsEvent) { AnalyticsClient.shared.track(event) }
