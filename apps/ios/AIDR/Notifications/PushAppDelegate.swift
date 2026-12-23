import AIDRKit
import SwiftUI
import UIKit
import os

/// Receives the APNs device token and the silent refresh push. SwiftUI has no other way to get them.
final class PushAppDelegate: NSObject, UIApplicationDelegate {
  private static let log = Logger(subsystem: "oneni.aidr.app", category: "push")

  /// Replaced in tests.
  var received: @MainActor (Data) async -> Void = { await PushRegistrar.shared.received(token: $0) }
  var refresh: @MainActor () async -> Bool = { await BackgroundRefresh.pushed() }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    Task { await received(deviceToken) }
  }

  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
    // Expected in Debug builds, which carry no aps-environment entitlement.
    Self.log.notice("no device token: \(error.localizedDescription, privacy: .public)")
  }

  func application(
    _ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any]
  ) async -> UIBackgroundFetchResult {
    guard userInfo["kind"] as? String == "refresh" else { return .noData }
    return await refresh() ? .newData : .failed
  }
}

@MainActor
enum PushRegistration {
  /// Apple asks apps to register on every launch. `PushRegistrar` sends nothing when nothing changed.
  static func refresh() async {
    guard NotifyPrefs.enabled() else {
      // Also stops alerts when the server cannot be told right now.
      if UIApplication.shared.isRegisteredForRemoteNotifications { UIApplication.shared.unregisterForRemoteNotifications() }
      return await PushRegistrar.shared.sync()
    }
    let isPermitted = await NotifyScheduler.shared.authorization() == .authorized
    if !isPermitted, UIApplication.shared.isRegisteredForRemoteNotifications {
      UIApplication.shared.unregisterForRemoteNotifications()
    }
    await PushRegistrar.shared.permission(isPermitted)
    if isPermitted { UIApplication.shared.registerForRemoteNotifications() }
  }
}

/// Refreshes the registration when the app comes forward and when a choice it carries changes,
/// wherever that happens: Settings, onboarding, the topic menu or account sync.
struct PushRegistrationSync: ViewModifier {
  let prefs: ReaderPrefs
  let isActive: Bool
  @AppStorage(SettingsKey.notifyEnabled) private var enabled = false
  @AppStorage(SettingsKey.notifyTrending) private var trending = true
  @AppStorage(SettingsKey.notifyHours) private var hours = NotifyHours.anytime.rawValue
  @AppStorage(SettingsKey.notifyWindowStart) private var windowStart = NotifyWindow.defaultCustomStart
  @AppStorage(SettingsKey.notifyWindowEnd) private var windowEnd = NotifyWindow.defaultCustomEnd
  @AppStorage(SettingsKey.notifyWeekdays) private var weekdays = false

  private struct Trigger: Equatable {
    var isActive, enabled, trending, weekdays: Bool
    var hours: String
    var windowStart, windowEnd: Int
    var lang: Lang
    var topics: Set<ReaderInterest>
  }

  func body(content: Content) -> some View {
    let trigger = Trigger(
      isActive: isActive, enabled: enabled, trending: trending, weekdays: weekdays, hours: hours,
      windowStart: windowStart, windowEnd: windowEnd, lang: prefs.language.resolve(), topics: prefs.topicFilter)
    content.task(id: trigger) {
      guard isActive else { return }
      // Several taps in a row are one request; the server allows ten a minute.
      do { try await Task.sleep(for: .seconds(1)) } catch { return }
      await PushRegistration.refresh()
    }
  }
}
