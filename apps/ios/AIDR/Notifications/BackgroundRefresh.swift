import AIDRKit
import BackgroundTasks
import Foundation
import os

enum BackgroundRefresh {
  private static let log = Logger(subsystem: "oneni.aidr.app", category: "refresh")

  static let foregroundInterval: TimeInterval = 120

  @MainActor
  static func handle() async {
    schedule()
    await RefreshJob.run()
  }

  @MainActor
  static func foreground() async {
    let defaults = UserDefaults.standard
    let now = Date().timeIntervalSince1970
    guard now - defaults.double(forKey: SettingsKey.lastRefresh) > foregroundInterval else { return }
    defaults.set(now, forKey: SettingsKey.lastRefresh)
    await RefreshJob.run()
  }

  static func schedule() {
    let request = BGAppRefreshTaskRequest(identifier: RefreshJob.taskID)
    let defaults = UserDefaults.standard
    request.earliestBeginDate = NotifyPrefs.earliestRefresh(
      now: Date(), enabled: NotifyPrefs.enabled(defaults) && NotifyPrefs.daily(defaults),
      minutes: NotifyPrefs.minutes(defaults))
    do {
      try BGTaskScheduler.shared.submit(request)
    } catch {
      log.notice("background refresh not scheduled: \(error.localizedDescription, privacy: .public)")
    }
  }
}
