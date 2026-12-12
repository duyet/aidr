import AIDRKit
import Foundation

@MainActor
enum OnboardingLaunch {
  private(set) static var showsAtLaunch = false

  static func settle() {
    let saved = ContentClient.live.cache.readMeta(.feed) != nil
    let state = OnboardingGate.settle(hasSavedEdition: saved)
    showsAtLaunch = SettingsHooks.showsOnboarding(pending: state == .pending)
  }
}
