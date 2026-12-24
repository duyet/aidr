import AIDRKit
import SwiftUI


struct RootView: View {
  let app: AppState
  @State private var today = TodayStore()
  @State private var prefsStore = ReaderPrefsStore.shared
  @State private var selection = AppTab.launch.tab
  @State private var search = SearchModel()
  @State private var launchSegment = AppTab.launch.segment
  @State private var todayOpening: String?
  @Namespace private var todayZoom
  @Namespace private var feedZoom
  @Namespace private var archiveZoom
  @Namespace private var searchZoom
  @Environment(\.dynamicTypeSize) private var systemTypeSize
  @Environment(\.colorScheme) private var colorScheme

  private enum AppTab: String, Hashable {
    case today, feed, archive, search

    static var launch: (tab: AppTab, segment: ArchiveSegment?) {
      #if DEBUG
      let value = UserDefaults.standard.string(forKey: "aidr.ui.tab")
      switch value {
      case "weeks": return (.archive, .weeks)
      case "calendar": return (.archive, .calendar)
      default: return (value.flatMap(AppTab.init(rawValue:)) ?? .feed, nil)
      }
      #else
      return (.feed, nil)
      #endif
    }
  }

  private var prefs: ReaderPrefs { prefsStore.prefs }
  private var lang: Lang { prefs.language.resolve() }
  private var feedFront: Bool { selection == .feed && !app.feedPageOpen }
  private var onArtwork: Bool { app.onDarkArtwork && feedFront }
  private var barScheme: ColorScheme { onArtwork ? .dark : (prefs.appearance.colorScheme ?? colorScheme) }

  var body: some View {
    @Bindable var app = app
    TabView(selection: $selection) {
      Tab(value: AppTab.today) {
        TodayView(store: today, lang: lang, opening: $todayOpening)
          .aidrNoTabBarBand()
          .environment(\.storySurface, .today)
          .environment(\.storyZoom, todayZoom)
          .toolbarColorScheme(barScheme, for: .tabBar)
      } label: {
        TodayTabLabel(lang: lang)
          .environment(prefsStore)
      }
      Tab("Feed", systemImage: "text.line.first.and.arrowtriangle.forward", value: AppTab.feed) {
        BriefTab(lang: lang, isSelected: selection == .feed)
          .environment(\.storySurface, .feed)
          .environment(\.storyZoom, feedZoom)
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
      Tab(lang == .vi ? "Lưu trữ" : "Archive", systemImage: "calendar", value: AppTab.archive) {
        ArchiveTab(lang: lang, initial: launchSegment)
          .aidrNoTabBarBand()
          .environment(\.storyZoom, archiveZoom)
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
      Tab(lang == .vi ? "Tìm kiếm" : "Search", systemImage: "magnifyingglass", value: AppTab.search, role: .search) {
        SearchTab(store: today, model: search, lang: lang)
          .aidrNoTabBarBand()
          .environment(\.storyZoom, searchZoom)
          .toolbarColorScheme(barScheme, for: .tabBar)
      }
    }
    .tabViewStyle(.sidebarAdaptable)
    .aidrTabBarMinimize(pinned: feedFront)
    .toolbar(app.briefChromeHidden && feedFront ? .hidden : .automatic, for: .tabBar)
    .tint(onArtwork ? Color.white : Palette.foreground)
    .background(Palette.background)
    .id(systemTypeSize)
    .preferredColorScheme(prefs.appearance.colorScheme)
    .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
    .environment(prefsStore)
    .environment(app)
    .environment(today)
    .onChange(of: app.searchRequest) { _, request in
      guard let request else { return }
      selection = .search
      search.open(request.query)
      app.searchRequest = nil
    }
    .onChange(of: app.storyRequest, initial: true) { _, id in
      guard let id else { return }
      selection = .today
      todayOpening = id
      app.storyRequest = nil
    }
    .onChange(of: app.routeRequest) { _, route in
      if route != nil { selection = .today }
    }
    .onChange(of: app.timelineRequest) { _, timeline in
      if timeline != nil { selection = .today }
    }
    .onAppear { if SettingsHooks.showSettings { app.showSettings = true } }
    .sheet(isPresented: $app.showSettings) {
      SettingsScreen(lang: lang)
        .environment(prefsStore)
        .environment(app)
        .preferredColorScheme(prefs.appearance.colorScheme)
        .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
        .aidrFormSheet()
    }
  }
}
