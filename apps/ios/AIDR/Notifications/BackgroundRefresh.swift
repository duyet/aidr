import AIDRKit
import BackgroundTasks
import Foundation
import os

enum BackgroundRefresh {
  private static let log = Logger(subsystem: "oneni.aidr.app", category: "refresh")

  static let foregroundInterval: TimeInterval = 120
  /// iOS gives a silent push about 30 seconds.
  static let pushedLimit: Duration = .seconds(25)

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

  /// The server's silent push: a new edition is out, so ask for it even if the saved one is recent.
  @MainActor
  static func pushed() async -> Bool {
    UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: SettingsKey.lastRefresh)
    return await limited(to: pushedLimit) { await RefreshJob.run(force: true) }
  }

  /// False when the work is not done in time. It is cancelled then but not waited for: a feed
  /// request shared with the rest of the app does not stop with the task that asked for it.
  @MainActor
  static func limited(to limit: Duration, _ work: @escaping @MainActor () async -> Bool) async -> Bool {
    let (results, result) = AsyncStream.makeStream(of: Bool.self)
    let job = Task {
      result.yield(await work())
      result.finish()
    }
    let timer = Task {
      do { try await Task.sleep(for: limit) } catch { return }
      job.cancel()
      result.yield(false)
      result.finish()
    }
    defer { timer.cancel() }
    for await first in results { return first }
    return false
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
