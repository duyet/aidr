import AIDRKit
import SwiftUI

struct StoryOpener {
  let open: @MainActor (Route) -> Void
}

private struct StoryOpenerKey: EnvironmentKey {
  static var defaultValue: StoryOpener? { nil }
}

extension EnvironmentValues {
  var storyOpener: StoryOpener? {
    get { self[StoryOpenerKey.self] }
    set { self[StoryOpenerKey.self] = newValue }
  }
}

