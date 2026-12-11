import AIDRKit
import Foundation
import Testing

/// The first-launch setup shows to a new reader only. A reader of an earlier
/// build keeps their settings and is never sent through it.
@MainActor
struct OnboardingGateTests {
  private func fresh() -> UserDefaults {
    UserDefaults(suiteName: "OnboardingGateTests-\(UUID().uuidString)")!
  }

  @Test func aNewReaderSeesItUntilTheyFinishOrSkip() {
    let defaults = fresh()
    #expect(OnboardingGate.settle(defaults, hasSavedEdition: false) == .pending)
    // The launch refresh writes this right after: the answer must not change.
    defaults.set(Date().timeIntervalSince1970, forKey: SettingsKey.lastRefresh)
    #expect(OnboardingGate.settle(defaults, hasSavedEdition: true) == .pending, "quit halfway, it shows again")
    OnboardingGate.close(.skipped, defaults)
    #expect(OnboardingGate.settle(defaults, hasSavedEdition: false) == .skipped)
  }

  @Test func aReaderOfAnEarlierBuildIsNeverSentThroughIt() throws {
    let keys = [
      ReaderPrefsStore.defaultsKey, SettingsKey.lastRefresh, SettingsKey.notifyEnabled, SettingsKey.notifyMinutes,
      ReadStateStore.defaultsKey, AnalyticsClient.idKey,
    ]
    for key in keys {
      let defaults = fresh()
      defaults.set(true, forKey: key)
      #expect(OnboardingGate.settle(defaults, hasSavedEdition: false) == .finished, "\(key) means the app ran before")
      #expect(defaults.string(forKey: OnboardingGate.key) == "finished")
    }
    #expect(OnboardingGate.settle(fresh(), hasSavedEdition: true) == .finished, "a saved edition means the app ran before")
  }

  @Test func theirSavedChoicesStayAsTheyWere() throws {
    let defaults = fresh()
    let store = ReaderPrefsStore(defaults: defaults)
    store.prefs.appearance = .night
    store.prefs.accent = .green
    #expect(OnboardingGate.settle(defaults, hasSavedEdition: false) == .finished)
    let relaunched = ReaderPrefsStore(defaults: defaults)
    #expect(relaunched.prefs.appearance == .night)
    #expect(relaunched.prefs.accent == .green)
    #expect(relaunched.prefs.interests.isEmpty, "no interests: every list keeps its editorial order")
  }
}
