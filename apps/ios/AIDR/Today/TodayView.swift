import AIDRKit
import SwiftUI

struct TodayView: View {
  @Bindable var store: TodayStore
  let lang: Lang
  @Binding var opening: String?

  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.horizontalSizeClass) private var widthClass
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @State private var path: [Route] = []
  @State private var choosingTopic = false
  @State private var pane = CGSize.zero
  @State private var papers = SavedContentStore<PapersPage>.papers()
  @AppStorage(SettingsKey.paperCardDismissed) private var dismissedPaper = ""
  @AppStorage(SettingsKey.feedStyle) private var feedStyleRaw = FeedStyle.automatic.rawValue

  var body: some View {
    NavigationStack(path: $path) {
      framed
        .animation(Motion.fade, value: store.feed == nil)
        .background(Palette.background)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { masthead }
        .routeDestinations(lang: lang)
    }
    .onGeometryChange(for: CGSize.self, of: { $0.size }, action: { pane = $0 })
    .sheet(isPresented: $choosingTopic) {
      if let feed = store.feed {
        TopicSheet(store: store, feed: feed, lang: lang) { route in push(route) }
          .environment(prefsStore)
          .environment(appState)
          .preferredColorScheme(prefsStore.prefs.appearance.colorScheme)
          .dynamicTypeSize(prefsStore.prefs.textSize.dynamicTypeRange)
      }
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .environment(\.storySurface, .today)
    .task(id: lang) { await store.refreshIfStale(lang: lang) }
    .task(id: filterToken) {
      await store.loadFilterHistory(tag: store.tag, topics: prefsStore.prefs.topicFilter)
    }
    .task { await papers.load() }
    .onChange(of: newsWidgetToken, initial: true) { _, token in
      guard token != "none", let feed = store.feed else { return }
      WidgetSnapshotWriter.store(
        .news, WidgetHeadlines.news(feed, lang: lang), edition: newsEdition(feed))
    }
    .onChange(of: paperWidgetToken, initial: true) { _, token in
      guard token != "none", let page = papers.value else { return }
      let rows = WidgetHeadlines.papers(page, lang: lang)
      WidgetSnapshotWriter.store(
        .papers, rows, edition: WidgetEdition(lang: lang, date: rows.first?.date, updatedAt: papers.savedAt))
    }
    .onChange(of: appState.timelineRequest, initial: true) { _, request in
      guard let request else { return }
      appState.timelineRequest = nil
      if prefsStore.prefs.timeline != request { prefsStore.prefs.timeline = request }
      path = []
    }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active {
        Task { await store.refreshIfStale(lang: lang) }
        Task { await papers.load() }
      }
    }
    .onChange(of: appState.routeRequest, initial: true) { _, route in
      guard let route else { return }
      appState.routeRequest = nil
      push(route)
    }
    .onChange(of: opening, initial: true) { _, id in
      guard let id else { return }
      opening = nil
      push(.notifiedStory(id: id))
    }
  }

  private func push(_ route: Route) {
    if Motion.enabled {
      path.append(route)
    } else {
      var transaction = Transaction()
      transaction.disablesAnimations = true
      withTransaction(transaction) { path.append(route) }
    }
  }

  private var timeline: TodayTimeline { prefsStore.prefs.timeline }

  private var filterToken: String {
    let topics = prefsStore.prefs.topicFilter.map(\.rawValue).sorted().joined(separator: ",")
    return "\(store.tag ?? "")|\(topics)"
  }

  private func newsEdition(_ feed: Feed) -> WidgetEdition {
    WidgetHeadlines.newsEdition(feed, lang: lang, checkedAt: store.savedAt)
  }

  /// The widget shows the time to the minute, so a second check in one minute writes nothing.
  private func minute(_ date: Date?) -> Int { date.map { Int($0.timeIntervalSince1970 / 60) } ?? 0 }

  private var newsWidgetToken: String {
    guard let feed = store.feed else { return "none" }
    let edition = newsEdition(feed)
    let rows = WidgetHeadlines.news(feed, lang: lang).map { "\($0.id)\t\($0.title)\t\($0.image ?? "")" }
    return (["\(edition.count ?? 0)\t\(minute(edition.updatedAt))"] + rows).joined(separator: "\n")
  }

  private var paperWidgetToken: String {
    guard let page = papers.value else { return "none" }
    let rows = WidgetHeadlines.papers(page, lang: lang).map { "\($0.id)\t\($0.title)\t\($0.image ?? "")" }
    return (["\(lang.rawValue)\t\(minute(papers.savedAt))"] + rows).joined(separator: "\n")
  }

  @ToolbarContentBuilder private var masthead: some ToolbarContent {
    ToolbarItem(placement: .topBarLeading) {
      TimelineMenu(lang: lang)
    }
    // The paper, and the cards of the grid, run under a clear bar. There the menu needs its own
    // glass to stay readable.
    .aidrHiddenSharedBackground(timeline != .papers && gridColumns == nil)
    if DeviceName.isPad, timeline == .news {
      ToolbarItem(placement: .topBarTrailing) { FeedStyleMenu(lang: lang) }
    }
    if store.feed != nil, timeline == .news {
      ToolbarItem(placement: .topBarTrailing) {
        TopicMenu(
          store: store, lang: lang, isPresented: $choosingTopic,
          iconOnly: TodayBarLayout.topicIsIconOnly(containerWidth: pane.width))
      }
    }
    if timeline != .models {
      ToolbarItem(placement: .topBarTrailing) { SettingsButton(lang: lang) }
    }
  }

  private var todaysPaper: PaperOfDay? {
    guard let paper = papers.value?.today(), paper.date != dismissedPaper else { return nil }
    return paper
  }

  /// The news grid uses the pane. Every other page, and a list, keeps the reading column.
  @ViewBuilder private var framed: some View {
    if gridColumns == nil {
      content.aidrReadingColumn()
    } else {
      content
    }
  }

  /// Nil is the list. A number is how many card columns the news grid uses.
  private var gridColumns: Int? {
    guard timeline == .news else { return nil }
    let style = FeedStyle(rawValue: feedStyleRaw) ?? .automatic
    guard FeedLayout.showsGrid(style: style, regularWidth: widthClass == .regular, pad: DeviceName.isPad) else {
      return nil
    }
    // The first frame has no size yet. Portrait iPad is two columns until the pane is measured.
    guard pane.width > 0 else { return DeviceName.isPad ? 2 : 1 }
    return FeedLayout.columns(
      width: pane.width, height: pane.height, phone: !DeviceName.isPad, accessibility: typeSize.isAccessibilitySize)
  }

  @ViewBuilder private var content: some View {
    switch timeline {
    case .news: news
    case .papers: PaperScreen(date: nil, lang: lang, asTimeline: true)
    case .models: ModelReleasesScreen(lang: lang, asTimeline: true).id(lang)
    }
  }

  @ViewBuilder private var news: some View {
    if let feed = store.feed {
      TodayPage(
        store: store, feed: feed, lang: lang, refreshFailed: store.refreshFailed,
        savedAt: store.savedAt, paper: todaysPaper, dismissPaper: { dismissedPaper = $0 },
        refresh: { await store.refresh(lang: lang) }, columns: gridColumns, width: pane.width)
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.refresh(lang: lang) }
    } else {
      BrandLoadingView(lang: lang)
    }
  }
}

private struct TodayPage: View {
  @Bindable var store: TodayStore
  let feed: Feed
  let lang: Lang
  let refreshFailed: Bool
  let savedAt: Date?
  let paper: PaperOfDay?
  let dismissPaper: (String) -> Void
  let refresh: @MainActor () async -> Void
  var columns: Int?
  var width: CGFloat = 0

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @State private var marks: [String: RankMark] = [:]

  var body: some View {
    let filter = TodayFilter(store: store, feed: feed, lang: lang, prefs: prefsStore.prefs)
    let briefCount = TodayDigest.unique(TodayDigest.rows(feed, lang: lang)).count
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if refreshFailed {
          OfflineBanner(savedAt: savedAt, lang: lang)
            .padding(.horizontal, Spacing.lg)
            .padding(.bottom, Spacing.sm)
        }
        if let date = filter.date, let heading = TodayFormat.dayTitle(date, lang: lang) {
          TimelineView(.everyMinute) { context in
            DayHeader(
              heading: heading,
              summary: TodayFormat.summary(
                count: filter.stories.count, onTopics: filter.onTopicsToday, inBrief: briefCount,
                updatedAt: savedAt ?? feed.updatedDate, offline: refreshFailed, now: context.date, lang: lang)
            )
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.top, 2)
          .padding(.bottom, Spacing.sm)
        }
        if let paper {
          PaperCard(paper: paper, lang: lang) {
            withAnimation(Motion.quick) { dismissPaper(paper.date) }
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.bottom, Spacing.sm)
          .transition(.opacity)
        }
        ContinueRow(feed: feed, lang: lang)
        switch store.mode {
        case .brief:
          DigestSection(
            store: store, feed: feed, lang: lang, tag: filter.tag, columns: columns, width: width)
            .id("digest")
          MoreSection(
            store: store, feed: feed, lang: lang, filter: filter, marks: marks,
            trending: TrendingNow.ids(feed, lang: lang), columns: columns, width: width)
        case .ranked:
          RankedSection(
            stories: filter.ranked,
            filtered: filter.isFiltered, noTopicMatch: filter.noTopicMatch, learned: feed.learnedKeywords, lang: lang,
            marks: marks, trending: TrendingNow.ids(feed, lang: lang), columns: columns, width: width
          )
          .padding(.top, Spacing.md)
        }
      }
      .padding(.bottom, Spacing.xxl)
    }
    .refreshable { await refresh() }
    .onAppear { appState.storyIDs = storyIDs(filter) }
    .onChange(of: storyIDs(filter), initial: true) { _, ids in
      appState.storyIDs = ids
    }
    .onChange(of: filter.day.map(\.id), initial: true) { _, ids in
      let list = "ranked-\(lang.rawValue)\(prefsStore.prefs.bilingual ? "-bilingual" : "")"
      marks = RankBoard.marks(list: list, date: filter.date ?? "", ids: ids)
    }
  }

  private func storyIDs(_ filter: TodayFilter) -> [String] { filter.ranked.map(\.id) }
}

struct NoTopicStories: View {
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(lang.pick("Hôm nay chưa có tin nào về chủ đề bạn chọn.", "No stories on your topics today yet."))
        .font(.inter(15, relativeTo: .body))
        .foregroundStyle(Palette.body)
        .fixedSize(horizontal: false, vertical: true)
      Button {
        withAnimation(Motion.spring) { prefsStore.prefs.onlyMyTopics = false }
      } label: {
        Text(lang.pick("Xem mọi chủ đề", "Show all topics"))
          .font(.inter(14, .medium, relativeTo: .subheadline))
          .foregroundStyle(Palette.accent)
          .frame(minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("topics-empty-all")
    }
    .padding(Spacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.sm)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("topics-empty")
  }
}

private struct DayHeader: View {
  let heading: String
  let summary: String

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(heading)
        .font(.headline(28, .semibold, relativeTo: .title))
        .tracking(-0.4)
        .foregroundStyle(Palette.foreground)
      Text(summary)
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .accessibilityIdentifier("day-header")
  }
}
