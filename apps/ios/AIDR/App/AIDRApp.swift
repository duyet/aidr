import AIDRKit
import ClerkKit
import SwiftUI
import UserNotifications

@main
struct AIDRApp: App {
  @UIApplicationDelegateAdaptor(PushAppDelegate.self) private var pushDelegate
  private let notifyDelegate = NotifyDelegate()

  init() {
    AccountSetup.configure()
    URLCache.shared = URLCache(memoryCapacity: 16 * 1024 * 1024, diskCapacity: 200 * 1024 * 1024)
    #if DEBUG
    AppStoreFixture.installIfRequested()
    #endif
    OnboardingLaunch.settle()
    UNUserNotificationCenter.current().delegate = notifyDelegate
    SettingsHooks.applyPrefs()
    SettingsHooks.resetShareMemory()
    SettingsHooks.resetPaperCard()
    SettingsHooks.resetModelsFilter()
    SettingsHooks.resetTaste()
    Task.detached(priority: .utility) { ContentCache.removeLegacyFiles() }
    Task.detached(priority: .userInitiated) { _ = await ContentClient.live.savedFeed() }
  }

  var body: some Scene {
    WindowGroup {
      #if DEBUG
      SplitPane { RootHost().environment(Clerk.shared) }
      #else
      RootHost()
        .environment(Clerk.shared)
      #endif
    }
    .backgroundTask(.appRefresh(RefreshJob.taskID)) {
      await BackgroundRefresh.handle()
    }
  }
}
