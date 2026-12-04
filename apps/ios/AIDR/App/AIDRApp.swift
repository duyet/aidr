import AIDRKit
import SwiftUI
import UserNotifications

@main
struct AIDRApp: App {
  /// UNUserNotificationCenter keeps its delegate weakly, so the app holds it.
  private let notifyDelegate = NotifyDelegate()

  init() {
    // Thumbnails go through URLCache, so a relaunch paints them offline.
    URLCache.shared = URLCache(memoryCapacity: 50 * 1024 * 1024, diskCapacity: 200 * 1024 * 1024)
    #if DEBUG
      // `-AIDR_FIXTURE appstore`: the App Store screenshots read the bundled fixture, never the network.
      // Debug only: a Release build ignores every launch-argument hook.
      AppStoreFixture.installIfRequested()
    #endif
    // Set before launch finishes so a tap that cold-starts the app is delivered.
    UNUserNotificationCenter.current().delegate = notifyDelegate
    #if DEBUG
      SettingsHooks.applyPrefs()
      SettingsHooks.resetShareMemory()
    #endif
    // The previous cache layout (feed.json, archive/, Caches stories/) is
    // unused now; its files would sit on disk for ever.
    Task.detached(priority: .utility) { ContentCache.removeLegacyFiles() }
    // The saved edition decodes off the main actor while the first frame is
    // built; the launch tab's store then finds it in memory.
    Task.detached(priority: .userInitiated) { _ = await ContentClient.live.savedFeed() }
  }

  var body: some Scene {
    WindowGroup {
      RootHost()
    }
    .backgroundTask(.appRefresh(RefreshJob.taskID)) {
      await BackgroundRefresh.handle()
    }
  }
}
