import AIDRKit
import Foundation

/// Whether the first-launch setup shows on this launch. `AIDRApp.init` settles
/// it before anything this launch saves (the launch refresh writes the time of
/// its fetch), so a reader of an earlier build is never taken for a new one.
@MainActor
enum OnboardingLaunch {
  private(set) static var showsAtLaunch = false

  static func settle() {
    let saved = ContentClient.live.cache.readMeta(.feed) != nil
    let state = OnboardingGate.settle(hasSavedEdition: saved)
    showsAtLaunch = SettingsHooks.showsOnboarding(pending: state == .pending)
  }
}
