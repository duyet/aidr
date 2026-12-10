import AIDRKit
import SwiftUI

struct TodayView: View {
  @Bindable var store: TodayStore
  let lang: Lang

  @Environment(\.scenePhase) private var scenePhase
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @State private var path: [Route] = []
  @State private var choosingTopic = false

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
        TopicSheet(store: store, feed: feed, lang: lang)
          .environment(prefsStore)
          .environment(appState)
          .preferredColorScheme(prefsStore.prefs.appearance.colorScheme)
          .dynamicTypeSize(prefsStore.prefs.textSize.dynamicTypeRange)
      }
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .environment(\.storySurface, .today)
    .task { await store.refreshIfStale() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await store.refreshIfStale() } }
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

  @ToolbarContentBuilder private var masthead: some ToolbarContent {
    ToolbarItem(placement: .topBarLeading) {
      HStack(spacing: Spacing.sm) {
        LogoMark()
        Text("AI;DR")
          .font(.headline(19, .semibold, relativeTo: .title3))
          .tracking(-0.3)
          .foregroundStyle(Palette.foreground)
      }
      .fixedSize()
      .accessibilityElement(children: .combine)
    }
    // A title, not a button: without this iOS 26 wraps it in a glass capsule that clips it.
    .aidrHiddenSharedBackground()
    if store.feed != nil {
      ToolbarItem(placement: .topBarTrailing) {
        TopicMenu(store: store, lang: lang, isPresented: $choosingTopic)
      }
    }
    ToolbarItem(placement: .topBarTrailing) { SettingsButton(lang: lang) }
  }

  @ViewBuilder private var content: some View {
    if let feed = store.feed {
      TodayPage(
        store: store, feed: feed, lang: lang, refreshFailed: store.refreshFailed,
        savedAt: store.savedAt, refresh: { await store.refresh() })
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
  let refresh: @MainActor () async -> Void

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(AppState.self) private var appState
  @State private var marks: [String: RankMark] = [:]

  var body: some View {
    let filter = TodayFilter(store: store, feed: feed, lang: lang, bilingual: prefsStore.prefs.bilingual)
    let briefCount = TodayDigest.unique(TodayDigest.rows(feed, lang: lang, category: nil)).count
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if refreshFailed { OfflineNote(lang: lang, savedAt: savedAt) }
        if let date = filter.date, let heading = TodayFormat.dayTitle(date, lang: lang) {
          // "updated 9m ago" ticks every minute, counted from the last fetch
          // this phone made, not from the server's clock.
          TimelineView(.everyMinute) { context in
            DayHeader(
              heading: heading,
              summary: TodayFormat.summary(
                count: filter.stories.count, inBrief: briefCount, updatedAt: savedAt ?? feed.updatedDate,
                offline: refreshFailed, now: context.date, lang: lang)
            )
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.top, 2)
          .padding(.bottom, Spacing.sm)
        }
        switch store.mode {
        case .brief:
          DigestSection(store: store, feed: feed, lang: lang, category: filter.category, tag: filter.tag)
            .id("digest")
          MoreSection(
            store: store, feed: feed, lang: lang, filter: filter, marks: marks,
            trending: TrendingNow.ids(feed, lang: lang))
        case .ranked:
          RankedSection(
            stories: filter.ranked,
            filtered: filter.category != nil || filter.tag != nil, learned: feed.learnedKeywords, lang: lang,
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

private struct OfflineNote: View {
  let lang: Lang
  let savedAt: Date?

  var body: some View {
    Label(
      FreshnessLabel.offlineNote(savedAt: savedAt, lang: lang),
      systemImage: "wifi.slash"
    )
    .font(.inter(12.5, .medium, relativeTo: .caption))
    .foregroundStyle(Palette.mutedForeground)
    .padding(.horizontal, Spacing.lg)
    .padding(.bottom, Spacing.sm)
    .accessibilityIdentifier("offline-note")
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
