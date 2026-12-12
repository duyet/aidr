import AIDRKit
import SwiftUI

struct TodayView: View {
  @Bindable var store: TodayStore
  let lang: Lang
  /// A story a tapped notification asked for. Pushed onto Today's stack, then cleared.
  @Binding var opening: String?

  @Environment(\.scenePhase) private var scenePhase
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @State private var path: [Route] = []
  @State private var choosingTopic = false
  /// The paper picks, for the card over the brief on a day with one.
  @State private var papers = SavedContentStore<PapersPage>.papers()
  @AppStorage(SettingsKey.paperCardDismissed) private var dismissedPaper = ""

  var body: some View {
    NavigationStack(path: $path) {
      content
        .background(Palette.background)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { masthead }
        .routeDestinations(lang: lang)
    }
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
    .task { await store.refreshIfStale() }
    .task { await papers.load() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active {
        Task { await store.refreshIfStale() }
        Task { await papers.load() }
      }
    }
    // Settings > Interests opens a daily pick here, with the tabs under it.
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

  /// With motion off (E-ink, Reduce Motion) the page appears without sliding.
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

  @ToolbarContentBuilder private var masthead: some ToolbarContent {
    ToolbarItem(placement: .topBarLeading) {
      TimelineMenu(lang: lang)
    }
    // A title that opens a menu: without this iOS 26 wraps it in a glass capsule that clips it.
    .aidrHiddenSharedBackground()
    // The topics narrow the news only.
    if store.feed != nil, timeline == .news {
      ToolbarItem(placement: .topBarTrailing) {
        TopicMenu(store: store, lang: lang, isPresented: $choosingTopic)
      }
    }
    ToolbarItem(placement: .topBarTrailing) { SettingsButton(lang: lang) }
  }

  /// Today's pick, unless the reader closed its card.
  private var todaysPaper: PaperOfDay? {
    guard let paper = papers.value?.today(), paper.date != dismissedPaper else { return nil }
    return paper
  }

  @ViewBuilder private var content: some View {
    switch timeline {
    case .news: news
    // The pages a daily pick pushes, here as Today's own list. A paper in the
    // archive and a release's story push on Today's stack as before.
    case .papers: PaperScreen(date: nil, lang: lang, asTimeline: true)
    case .models: ModelReleasesScreen(lang: lang, asTimeline: true).id(lang)
    }
  }

  @ViewBuilder private var news: some View {
    if let feed = store.feed {
      TodayPage(
        store: store, feed: feed, lang: lang, refreshFailed: store.refreshFailed,
        savedAt: store.savedAt, paper: todaysPaper, dismissPaper: { dismissedPaper = $0 },
        refresh: { await store.refresh() })
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.refresh() }
    } else {
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

/// The edition: day header, then the AI;DR digest with the rest of the day under it, or the ranked list.
private struct TodayPage: View {
  @Bindable var store: TodayStore
  let feed: Feed
  let lang: Lang
  let refreshFailed: Bool
  let savedAt: Date?
  /// Today's paper of the day, when there is one and its card is not closed.
  let paper: PaperOfDay?
  /// Closes the card for the pick of that date.
  let dismissPaper: (String) -> Void
  let refresh: @MainActor () async -> Void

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
          // "updated 9m ago" ticks every minute, counted from the last fetch
          // this phone made, not from the server's clock.
          TimelineView(.everyMinute) { context in
            DayHeader(
              heading: heading,
              // Every number holds for what the page lists: the day's stories,
              // how many are on the reader's topics when only those are listed,
              // and the brief, which is the same for everyone.
              summary: TodayFormat.summary(
                count: filter.stories.count, onTopics: filter.onTopics, inBrief: briefCount,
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
          DigestSection(store: store, feed: feed, lang: lang, tag: filter.tag)
            .id("digest")
          MoreSection(
            store: store, feed: feed, lang: lang, filter: filter, marks: marks,
            trending: TrendingNow.ids(feed, lang: lang))
        case .ranked:
          RankedSection(
            stories: filter.ranked,
            filtered: filter.isFiltered, noTopicMatch: filter.noTopicMatch, learned: feed.learnedKeywords, lang: lang,
            marks: marks, trending: TrendingNow.ids(feed, lang: lang)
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
    .onChange(of: filter.stories.map(\.id), initial: true) { _, ids in
      let list = "ranked-\(lang.rawValue)\(prefsStore.prefs.bilingual ? "-bilingual" : "")"
      marks = RankBoard.marks(list: list, date: filter.date ?? "", ids: ids)
    }
  }

  /// The stories a swipe on the story screen moves along: the ranked list. The
  /// brief sets its own digest order when a row opens.
  private func storyIDs(_ filter: TodayFilter) -> [String] { filter.ranked.map(\.id) }
}

/// "Only my topics" is on and none of today's stories is on the reader's
/// topics. Says so where the list would be, with a way back to every story: it
/// turns the switch off, as All topics in the sheet does, and keeps the topics.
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

/// "Wednesday, December 9" in the headline face, then "65 stories · 14 in the
/// brief · updated 2m ago" under it.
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

struct LogoMark: View {
  var size: CGFloat = 22

  var body: some View {
    Text(";")
      .font(.inter(size * 0.72, .bold))
      .foregroundStyle(Palette.signalInk)
      .frame(width: size, height: size)
      .background(Palette.signal, in: RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
      .accessibilityHidden(true)
  }
}
