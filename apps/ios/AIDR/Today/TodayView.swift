import AIDRKit
import SwiftUI

struct TodayView: View {
  @Bindable var store: TodayStore
  let lang: Lang

  @Environment(AppState.self) private var appState
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.scenePhase) private var scenePhase
  @State private var path: [Route] = []
  @State private var searchPresented = false
  /// The last `searchToken` this view acted on. Today may not be mounted when a
  /// keyword is searched from Feed, so it catches up when it first appears.
  @State private var handledSearchToken = 0

  var body: some View {
    NavigationStack(path: $path) {
      content
        .background(Palette.background)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { masthead }
        .searchable(
          text: $store.query,
          isPresented: $searchPresented,
          placement: .toolbar,
          prompt: lang == .vi ? "Tìm từ khóa hoặc #thẻ" : "Search keywords or #tags"
        )
        .searchSuggestions { suggestions }
        .aidrSearchToolbar()
        .routeDestinations(lang: lang)
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .environment(\.storySurface, store.query.isEmpty ? .today : .search)
    .task { await store.refreshIfStale() }
    // A hashtag tapped elsewhere: leave the open story and show the results.
    // A task, not onChange: when the tab was never shown, `searchable` ignores
    // `isPresented` set while the view is still being attached, so the field
    // opens only after the first layout pass (the keyword menu in Feed).
    .task(id: store.searchToken) {
      guard store.searchToken != handledSearchToken else { return }
      handledSearchToken = store.searchToken
      path.removeAll()
      try? await Task.sleep(for: .milliseconds(400))
      guard !Task.isCancelled else { return }
      searchPresented = true
    }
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

  /// Tags and topics that finish the word being typed.
  @ViewBuilder private var suggestions: some View {
    ForEach(store.suggestions(store.query, lang: lang), id: \.completion) { suggestion in
      Text(suggestion.kind == .topic ? Topic.label(suggestion.label, lang: lang) : suggestion.label)
        .searchCompletion(suggestion.completion)
        .accessibilityIdentifier("search-suggestion-\(suggestion.label)")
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
    .aidrHiddenSharedBackground()
    if store.feed != nil {
      ToolbarItem(placement: .topBarTrailing) { DigestMenu(store: store, lang: lang) }
    }
    ToolbarItem(placement: .topBarTrailing) {
      Button {
        appState.showSettings = true
      } label: {
        Text("Aa").font(.inter(16, .semibold))
      }
      .accessibilityLabel(lang == .vi ? "Cài đặt" : "Settings")
      .accessibilityIdentifier("settings-button")
    }
  }

  @ViewBuilder private var content: some View {
    if let feed = store.feed {
      if store.query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        TodayPage(
          store: store, feed: feed, lang: lang, refreshFailed: store.refreshFailed,
          savedAt: store.savedAt, refresh: { await store.refresh() })
      } else {
        SearchResultsView(
          results: TodayStories.visible(
            store.search(store.query, lang: lang), lang: lang, bilingual: prefsStore.prefs.bilingual),
          query: store.query, learned: feed.learnedKeywords, lang: lang,
          refresh: { await store.refresh() })
      }
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.refresh() }
    } else {
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

/// The edition: day header, chips, AI;DR digest, ranked list.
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
    let today = TodayStories.today(feed, lang: lang, bilingual: prefsStore.prefs.bilingual)
    let chips = TodayStories.chips(today.stories)
    let tags = TodayStories.tagChips(feed.trending, stories: today.stories)
    // A filter that left the feed on refresh no longer applies.
    let category = chips.contains { TodayStories.sameCategory($0.name, store.category) } ? store.category : nil
    let tag = tags.contains { $0.name == store.tag } ? store.tag : nil
    let ranked = TodayStories.filter(today.stories, category: category, tag: tag)
    let trending = TrendingNow.stories(feed, lang: lang, bilingual: prefsStore.prefs.bilingual)
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if refreshFailed { OfflineNote(lang: lang, savedAt: savedAt) }
        if let date = today.date, let heading = TodayFormat.dayHeading(date, lang: lang) {
          // "updated 9m ago" ticks every minute, counted from the last fetch
          // this phone made, not from the server's clock.
          TimelineView(.everyMinute) { context in
            DayHeader(
              heading: heading,
              summary: TodayFormat.summary(
                count: today.stories.count, updatedAt: savedAt ?? feed.updatedDate, offline: refreshFailed,
                now: context.date, lang: lang)
            )
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.top, 2)
        }
        if !trending.isEmpty {
          TrendingStrip(stories: trending, lang: lang)
            .padding(.top, Spacing.lg)
        }
        FilterChips(
          chips: chips, tags: tags, total: today.stories.count, category: $store.category,
          tag: $store.tag, lang: lang
        )
        .padding(.top, trending.isEmpty ? Spacing.xs : Spacing.md)
        DigestSection(store: store, feed: feed, lang: lang, category: category, tag: tag)
          .id("digest")
          .padding(.top, 2)
        RankedSection(
          stories: ranked,
          filtered: category != nil || tag != nil, learned: feed.learnedKeywords, lang: lang,
          marks: marks, trending: TrendingNow.ids(feed, lang: lang)
        )
        .padding(.top, Spacing.xl)
      }
      .padding(.bottom, Spacing.xxl)
    }
    .refreshable { await refresh() }
    .onAppear { appState.storyIDs = ranked.map(\.id) }
    .onChange(of: ranked.map(\.id), initial: true) { _, ids in
      appState.storyIDs = ids
    }
    .onChange(of: today.stories.map(\.id), initial: true) { _, ids in
      let list = "ranked-\(lang.rawValue)\(prefsStore.prefs.bilingual ? "-bilingual" : "")"
      marks = RankBoard.marks(list: list, date: today.date ?? "", ids: ids)
    }
  }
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

/// "Thứ Bảy, 28 thg 11, 2026 · 36 tin · cập nhật 9 phút trước" on one line. The
/// summary drops under the date when the line would not fit (VI, large text).
private struct DayHeader: View {
  let heading: String
  let summary: String

  private var title: some View {
    Text(heading)
      .font(.headline(17, .semibold, relativeTo: .headline))
      .tracking(-0.2)
      .foregroundStyle(Palette.foreground)
  }

  private var detail: some View {
    Text(summary)
      .font(.inter(12.5, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
  }

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
        title
        detail
      }
      .fixedSize(horizontal: true, vertical: false)
      VStack(alignment: .leading, spacing: 2) {
        title
        detail
      }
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
      .background(Palette.signal, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
      .accessibilityHidden(true)
  }
}
