import AIDRKit
import ClerkKit
import SwiftUI

struct RootHost: View {
  @Environment(\.scenePhase) private var scenePhase
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var inbox = NotifyInbox.shared
  @State private var app = AppState(showOnboarding: OnboardingLaunch.showsAtLaunch)

  var body: some View {
    let prefs = prefsStore.prefs
    RootView(app: app)
      .accessibilityHidden(app.showOnboarding)
      .overlay {
        if app.showOnboarding {
          OnboardingFlow(store: prefsStore) { state in
            OnboardingGate.close(state)
            withAnimation(Motion.quick) { app.showOnboarding = false }
          }
          .transition(.opacity)
        }
      }
      .preferredColorScheme(prefs.appearance.colorScheme)
      .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
      .onChange(of: inbox.storyID, initial: true) { _, id in
        guard let id else { return }
        inbox.storyID = nil
        if app.showSettings {
          app.showSettings = false
          app.storyRequest = id
        } else {
          dismissPresented { app.storyRequest = id }
        }
      }
      .task { await BackgroundRefresh.foreground() }
      .onChange(of: Clerk.shared.user?.id, initial: true) { _, id in
        if let id {
          PrefsSync.shared.signedIn(id)
        } else {
          PrefsSync.shared.signedOut()
        }
      }
      .onChange(of: scenePhase, initial: true) { _, phase in
        if phase == .active { AnalyticsClient.shared.opened() }
      }
      .task(id: scenePhase == .active) {
        guard scenePhase == .active else { return }
        await AnalyticsClient.shared.run()
      }
      #if DEBUG
      .task {
        guard let hook = SettingsHooks.notifyStoryAfterLaunch else { return }
        try? await Task.sleep(for: .seconds(hook.delay))
        inbox.open(hook.id)
      }
      #endif
      .onChange(of: scenePhase) { _, phase in
        switch phase {
        case .active:
          Task { await BackgroundRefresh.foreground() }
          PrefsSync.shared.foreground()
        case .background:
          BackgroundRefresh.schedule()
          Task { await AnalyticsClient.shared.flush() }
        default: break
        }
      }
  }

  private func dismissPresented(then: @escaping @MainActor () -> Void) {
    let root = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first(where: \.isKeyWindow)?
      .rootViewController
    guard let presented = root?.presentedViewController else { return then() }
    presented.dismiss(animated: true) {
      Task { @MainActor in then() }
    }
  }
}
