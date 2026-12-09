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
  @State private var selection = AppTab.atLaunch
  /// The system Dynamic Type setting. Font sizes are computed when a view
  /// is built and UIFontMetrics is not observable, so a change of the system
  /// setting rebuilds the tree.
  @Environment(\.dynamicTypeSize) private var systemTypeSize
  @Environment(\.colorScheme) private var colorScheme

  private enum AppTab: String, Hashable {
    case today, feed, weeks, calendar

    /// A reader starts on Feed. In Debug builds `-aidr.ui.tab today|feed|weeks|calendar`
    /// (UI tests) picks another tab at launch.
    static var atLaunch: AppTab {
      #if DEBUG
      return UserDefaults.standard.string(forKey: "aidr.ui.tab").flatMap(AppTab.init(rawValue:)) ?? .feed
      #else
      return .feed
      #endif
    }
  }

  private var prefs: ReaderPrefs { prefsStore.prefs }
  private var lang: Lang { prefs.language.resolve() }
  private var onArtwork: Bool { app.onDarkArtwork && selection == .feed }
  /// The tab bar's scheme, pinned: left to itself the glass picks light or
  /// dark from the picture under it, and the selected item, tinted for the
  /// reader's appearance, can vanish into it. On artwork it is dark.
  private var barScheme: ColorScheme { onArtwork ? .dark : (prefs.appearance.colorScheme ?? colorScheme) }

  var body: some View {
    @Bindable var app = app
    TabView(selection: $selection) {
      Tab(lang == .vi ? "Hôm nay" : "Today", systemImage: "newspaper", value: AppTab.today) {
        TodayView(store: today, lang: lang)
          .environment(\.storySurface, .today)
          .noTabBarBand()
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
      // "Feed" in both languages: it is the word Vietnamese apps use too.
      Tab("Feed", systemImage: "text.line.first.and.arrowtriangle.forward", value: AppTab.feed) {
        BriefTab(lang: lang, isSelected: selection == .feed)
          .environment(\.storySurface, .feed)
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
      Tab(lang == .vi ? "Tuần" : "Weeks", systemImage: "calendar.day.timeline.left", value: AppTab.weeks) {
        WeeksTab(lang: lang)
          .environment(\.storySurface, .weeks)
          .noTabBarBand()
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
      Tab(lang == .vi ? "Lịch" : "Calendar", systemImage: "calendar", value: AppTab.calendar) {
        CalendarTab(lang: lang)
          .environment(\.storySurface, .calendar)
          .noTabBarBand()
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
    }
    // The list tabs tuck the bar away while they scroll. The Feed tab pages
    // vertically, and a bar that shrinks at every swipe is in the way there.
    .aidrTabBarMinimize(pinned: selection == .feed)
    .toolbar(app.briefChromeHidden && selection == .feed ? .hidden : .automatic, for: .tabBar)
    .tint(onArtwork ? Color.white : Palette.foreground)
    .background(Palette.background)
    .id(systemTypeSize)
    .preferredColorScheme(prefs.appearance.colorScheme)
    .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
    .environment(prefsStore)
    .environment(app)
    // A hashtag tapped on any tab: Today opens with its results.
    .onChange(of: app.searchRequest) { _, request in
      guard let request else { return }
      selection = .today
      today.openSearch(request.query)
      app.searchRequest = nil
    }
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

extension View {
  /// No band behind the tab bar: the list tabs scroll straight under the glass,
  /// with no edge effect that blurs or paints over the last rows. Before iOS 26
  /// the bar is the system material.
  @ViewBuilder
  fileprivate func noTabBarBand() -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(true, for: .bottom)
    } else {
      self
    }
  }
}
