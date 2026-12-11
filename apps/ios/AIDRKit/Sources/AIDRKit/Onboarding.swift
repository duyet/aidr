import Foundation

/// Where the first-launch setup stands, saved as a string under `OnboardingGate.key`.
public enum OnboardingState: String, Sendable {
  /// A new reader who has neither finished nor skipped it. It shows at each
  /// launch until they do, so a reader who quits halfway sees it again.
  case pending
  case finished
  case skipped
}

/// Decides once per launch whether the setup shows. A reader who used an
/// earlier build never sees it on their own: their saved choices count as
/// proof, and they keep every setting. Settings > Interests runs it again.
@MainActor
public enum OnboardingGate {
  public static let key = "aidr.onboarding"

  /// Keys that a build without onboarding writes once the app has run. Read
  /// before this launch writes any of them.
  static var earlierUseKeys: [String] {
    [
      ReaderPrefsStore.defaultsKey, SettingsKey.lastRefresh, SettingsKey.notifyEnabled, SettingsKey.notifyMinutes,
      ReadStateStore.defaultsKey, AnalyticsClient.idKey,
    ]
  }

  /// The saved state, or, on the first launch of this build, `finished` for a
  /// reader with earlier use (or a saved edition on disk) and `pending` for a
  /// new one, saved so the answer never changes after this launch writes.
  @discardableResult
  public static func settle(_ defaults: UserDefaults = .standard, hasSavedEdition: Bool) -> OnboardingState {
    if let saved = defaults.string(forKey: key).flatMap(OnboardingState.init(rawValue:)) { return saved }
    let used = hasSavedEdition || earlierUseKeys.contains { defaults.object(forKey: $0) != nil }
    let state: OnboardingState = used ? .finished : .pending
    defaults.set(state.rawValue, forKey: key)
    return state
  }

  /// The reader finished or skipped it.
  public static func close(_ state: OnboardingState, _ defaults: UserDefaults = .standard) {
    defaults.set(state.rawValue, forKey: key)
  }
}
