import AIDRKit
import ClerkKit
import SwiftUI

struct RootHost: View {
  @Environment(\.scenePhase) private var scenePhase
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var inbox = NotifyInbox.shared
  @State private var app = AppState(showOnboarding: OnboardingLaunch.showsAtLaunch)
  @State private var openedLink = ""
  @State private var openedLinkAt = Date.distantPast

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
      .onOpenURL { url in
        openSiteLink(url)
      }
      .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
        guard let url = activity.webpageURL else { return }
        openSiteLink(url)
      }
      .task { await BackgroundRefresh.foreground() }
      .modifier(PushRegistrationSync(prefs: prefs, isActive: scenePhase == .active))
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

  private func openSiteLink(_ url: URL) {
    let key = url.absoluteString
    let now = Date()
    // onOpenURL and the browsing activity can both deliver one tap.
    if key == openedLink, now.timeIntervalSince(openedLinkAt) < 1 { return }
    openedLink = key
    openedLinkAt = now
    guard let link = SiteLink(url) else { return }
    if case .home = link { return }
    let apply: @MainActor () -> Void = {
      switch link {
      case .home:
        break
      case .story(let id):
        app.storyRequest = id
      case .day(let date):
        app.routeRequest = .day(date: date)
      case .week(let id):
        app.routeRequest = .week(id: id)
      case .papers(let date):
        app.routeRequest = .paper(date: date)
      case .models:
        app.routeRequest = .models
      case .timeline(let timeline):
        prefsStore.prefs.timeline = timeline
        app.timelineRequest = timeline
      }
    }
    if app.showSettings {
      app.showSettings = false
      apply()
    } else {
      dismissPresented(then: apply)
    }
  }

  private func dismissPresented(then: @escaping @MainActor () -> Void) {
    let root = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first(where: \.isKeyWindow)?
      .rootViewController
    Self.dismissPresented(over: root, then: then)
  }

  /// Dismisses from the root, which closes every sheet and cover above it. The presented controller
  /// would close only what it presents itself, such as Safari over a story's sources, and stay.
  static func dismissPresented(over root: UIViewController?, then: @escaping @MainActor () -> Void) {
    guard let root, root.presentedViewController != nil else { return then() }
    root.dismiss(animated: true) {
      Task { @MainActor in then() }
    }
  }
}
