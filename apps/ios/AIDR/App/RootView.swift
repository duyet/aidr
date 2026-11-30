import AIDRKit
import SwiftUI

/// The tab root. Each tab view owns its NavigationStack; feature folders own
/// the tab views, so lanes never edit this file.
///
/// Reader preferences: Font and Palette read the observable ReaderPrefsStore,
/// so views re-render in place when a preference changes. Navigation, scroll
/// positions and the open Settings sheet stay where they are.

struct RootView: View {
  /// Owned by RootHost, which also presents the notification story sheet and
  /// must close Settings first.
  let app: AppState
  @State private var today = TodayStore()
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var selection = AppTab.today
  /// The system Dynamic Type setting. Font sizes are computed when a view
  /// is built and UIFontMetrics is not observable, so a change of the system
  /// setting rebuilds the tree.
  @Environment(\.dynamicTypeSize) private var systemTypeSize

  private enum AppTab: Hashable { case today, brief, weeks, calendar }

  private var prefs: ReaderPrefs { prefsStore.prefs }
  private var lang: Lang { prefs.language.resolve() }
  private var onArtwork: Bool { app.onDarkArtwork && selection == .brief }

  var body: some View {
    @Bindable var app = app
    TabView(selection: $selection) {
      Tab(lang == .vi ? "Hôm nay" : "Today", systemImage: "newspaper", value: AppTab.today) {
        TodayView(store: today, lang: lang)
      }
      Tab("AI;DR", systemImage: "text.line.first.and.arrowtriangle.forward", value: AppTab.brief) {
        BriefTab(lang: lang)
      }
      Tab(lang == .vi ? "Tuần" : "Weeks", systemImage: "calendar.day.timeline.left", value: AppTab.weeks) {
        WeeksTab(lang: lang)
      }
      Tab(lang == .vi ? "Lịch" : "Calendar", systemImage: "calendar", value: AppTab.calendar) {
        CalendarTab(lang: lang)
      }
    }
    // The list tabs tuck the bar away while they scroll. The AI;DR tab pages
    // vertically, and a bar that shrinks at every swipe is in the way there.
    .aidrTabBarMinimize(pinned: selection == .brief)
    .toolbar(app.briefChromeHidden && selection == .brief ? .hidden : .automatic, for: .tabBar)
    // On artwork the bar is forced dark and the selected item white. Left to
    // itself the glass bar picks light or dark from the picture under it,
    // and a tint resolved from the reader's palette can then match the bar.
    .toolbarColorScheme(onArtwork ? .dark : nil, for: .tabBar)
    .tint(onArtwork ? Color.white : Palette.foreground)
    .background(Palette.background)
    .id(systemTypeSize)
    .preferredColorScheme(prefs.appearance.colorScheme)
    .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
    .environment(prefsStore)
    .environment(app)
    // `-aidr.ui.settings YES` (UI tests) opens Settings at launch.
    .onAppear { if SettingsHooks.showSettings { app.showSettings = true } }
    .sheet(isPresented: $app.showSettings) {
      SettingsScreen(lang: lang)
        .environment(prefsStore)
        .environment(app)
        .preferredColorScheme(prefs.appearance.colorScheme)
        .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
    }
  }
}
