import AIDRKit
import SwiftUI

/// Wraps RootView with the work that outlives a screen: the refresh on open and
/// return, and the story a tapped notification opens.
struct RootHost: View {
  @Environment(\.scenePhase) private var scenePhase
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var inbox = NotifyInbox.shared
  @State private var app = AppState()
  @State private var storyOpen = false
  @State private var clearing = false

  var body: some View {
    let prefs = prefsStore.prefs
    let lang = prefs.language.resolve()
    RootView(app: app)
      // The sheets below hang outside RootView, so they take the look from here.
      .preferredColorScheme(prefs.appearance.colorScheme)
      .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
      .sheet(item: storyTarget) { target in
        StorySheet(id: target.id, lang: lang)
          .environment(prefsStore)
          .environment(app)
          .background(Palette.background)
          .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
          .onAppear { storyOpen = true }
          .onDisappear { storyOpen = false }
      }
      // A tap while something else is presented: it goes first, the story follows
      // (two sheets cannot be presented at once and the second would be dropped).
      .onChange(of: inbox.storyID, initial: true) { _, id in
        guard id != nil else { return }
        if app.showSettings {
          app.showSettings = false
        } else if !storyOpen {
          dismissPresented()
        }
      }
      // A hashtag tapped on the notification's story: close it, Today shows the results.
      .onChange(of: app.searchRequest) { _, request in
        if request != nil { inbox.storyID = nil }
      }
      .task { await BackgroundRefresh.foreground() }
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
        case .active: Task { await BackgroundRefresh.foreground() }
        case .background:
          BackgroundRefresh.schedule()
          Task { await AnalyticsClient.shared.flush() }
        default: break
        }
      }
  }

  /// Closes the sheet or cover on top (Contribute, sources, Share as image, a Safari view, the gallery)
  /// and holds the story back until it is gone.
  private func dismissPresented() {
    let root = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first(where: \.isKeyWindow)?
      .rootViewController
    guard let presented = root?.presentedViewController else { return }
    clearing = true
    presented.dismiss(animated: true) {
      Task { @MainActor in clearing = false }
    }
  }

  private var storyTarget: Binding<StoryTarget?> {
    Binding(
      get: { app.showSettings || clearing ? nil : inbox.storyID.map(StoryTarget.init(id:)) },
      set: { if $0 == nil { inbox.storyID = nil } })
  }
}

private struct StoryTarget: Identifiable {
  let id: String
}

/// A tapped notification opens its story over whatever tab is showing.
private struct StorySheet: View {
  let id: String
  let lang: Lang
  @Environment(\.dismiss) private var dismiss
  @State private var path: [Route] = []

  var body: some View {
    NavigationStack(path: $path) {
      StoryScreen(id: id, lang: lang)
        .environment(\.storySurface, .notification)
        .routeDestinations(lang: lang)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button(lang == .vi ? "Đóng" : "Close") { dismiss() }
          }
        }
    }
    // Rows under the story (Read next) push onto this stack, and a long press can offer Open.
    .environment(\.storyOpener, StoryOpener { route in path.append(route) })
  }
}
