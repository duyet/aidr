import AIDRKit
import ClerkKit
import SwiftUI
import UserNotifications

@main
struct AIDRApp: App {
  /// UNUserNotificationCenter keeps its delegate weakly, so the app holds it.
  private let notifyDelegate = NotifyDelegate()

  init() {
    // First: anything that reads Clerk.shared before this trips its assertion.
    AccountSetup.configure()
    // Thumbnails go through URLCache, so a relaunch paints them offline.
    URLCache.shared = URLCache(memoryCapacity: 16 * 1024 * 1024, diskCapacity: 200 * 1024 * 1024)
    #if DEBUG
    // `-AIDR_FIXTURE appstore`: the App Store screenshots read the bundled fixture, never the network.
    AppStoreFixture.installIfRequested()
    #endif
    // Before the launch refresh and the prefs hook write anything the gate reads.
    OnboardingLaunch.settle()
    // Set before launch finishes so a tap that cold-starts the app is delivered.
    UNUserNotificationCenter.current().delegate = notifyDelegate
    SettingsHooks.applyPrefs()
    SettingsHooks.resetShareMemory()
    SettingsHooks.resetPaperCard()
    SettingsHooks.resetTaste()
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
        .environment(Clerk.shared)
    }
    .backgroundTask(.appRefresh(RefreshJob.taskID)) {
      await BackgroundRefresh.handle()
    }
  }
}
