import Foundation

public enum OnboardingState: String, Sendable {
  case pending
  case finished
  case skipped
}

@MainActor
public enum OnboardingGate {
  public static let key = "aidr.onboarding"

  static var earlierUseKeys: [String] {
    [
      ReaderPrefsStore.defaultsKey, SettingsKey.lastRefresh, SettingsKey.notifyEnabled, SettingsKey.notifyMinutes,
      ReadStateStore.defaultsKey, AnalyticsClient.idKey,
    ]
  }

  @discardableResult
  public static func settle(_ defaults: UserDefaults = .standard, hasSavedEdition: Bool) -> OnboardingState {
    if let saved = defaults.string(forKey: key).flatMap(OnboardingState.init(rawValue:)) { return saved }
    let used = hasSavedEdition || earlierUseKeys.contains { defaults.object(forKey: $0) != nil }
    let state: OnboardingState = used ? .finished : .pending
    defaults.set(state.rawValue, forKey: key)
    return state
  }

  public static func close(_ state: OnboardingState, _ defaults: UserDefaults = .standard) {
    defaults.set(state.rawValue, forKey: key)
  }
}
