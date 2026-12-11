import AIDRKit
import ClerkKit
import SwiftUI

/// Wraps RootView with the work that outlives a screen: the refresh on open and
/// return, and the story a tapped notification opens. That story is pushed on
/// Today, not shown in a sheet, so the tab bar stays under it.
struct RootHost: View {
  @Environment(\.scenePhase) private var scenePhase
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var inbox = NotifyInbox.shared
  @State private var app = AppState(showOnboarding: OnboardingLaunch.showsAtLaunch)

  var body: some View {
    let prefs = prefsStore.prefs
    RootView(app: app)
      // The tabs load the edition under the setup, so it is there when it closes.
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
      // A tap while a sheet or cover is up (Settings, Contribute, sources, the
      // gallery, a Safari view): it closes, and the story opens on Today under it.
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
      // Signed in: preferences merge with the account and follow it. Signed
      // out (and at launch until Clerk has loaded a session) nothing is sent.
      .onChange(of: Clerk.shared.user?.id, initial: true) { _, id in
        if let id {
          PrefsSync.shared.signedIn(id)
        } else {
          PrefsSync.shared.signedOut()
        }
      }
      // `initial` counts the launch itself, which is cold; each return is warm.
      .onChange(of: scenePhase, initial: true) { _, phase in
        if phase == .active { AnalyticsClient.shared.opened() }
      }
      // Flush every 30 s while the app is on screen.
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

  /// Closes the sheet or cover on top (Contribute, sources, Share as image, a Safari view, the gallery),
  /// then runs `then`: at once when nothing is presented.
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
