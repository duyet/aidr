import AIDRKit
import SwiftUI

/// The tab root. Each tab view owns its NavigationStack; feature folders own
/// the tab views, so lanes never edit this file.
///
/// Reader preferences: Font and Palette read the observable ReaderPrefsStore,
/// so views re-render in place when a preference changes. Navigation, scroll
/// positions and the open Settings sheet stay where they are.

struct RootView: View {
  @State private var today = TodayStore()
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var app = AppState()
  /// The system Dynamic Type setting. Font sizes are computed when a view
  /// is built and UIFontMetrics is not observable, so a change of the system
  /// setting rebuilds the tree.
  @Environment(\.dynamicTypeSize) private var systemTypeSize

  private var prefs: ReaderPrefs { prefsStore.prefs }
  private var lang: Lang { prefs.language.resolve() }

  var body: some View {
    @Bindable var app = app
    TabView {
      Tab(lang == .vi ? "Hôm nay" : "Today", systemImage: "newspaper") {
        TodayView(store: today, lang: lang)
      }
      Tab("AI;DR", systemImage: "text.line.first.and.arrowtriangle.forward") {
        BriefTab(lang: lang)
      }
      Tab(lang == .vi ? "Tuần" : "Weeks", systemImage: "calendar.day.timeline.left") {
        WeeksTab(lang: lang)
      }
      Tab(lang == .vi ? "Lịch" : "Calendar", systemImage: "calendar") {
        CalendarTab(lang: lang)
      }
    }
    .tabBarMinimizeBehavior(.onScrollDown)
    .tint(Palette.foreground)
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
