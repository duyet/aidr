import AIDRKit
import SwiftUI

/// The Search tab: trending tags and today's trending stories while the field
/// is empty, then the keyword, how many stories match, related tags and the results.
struct SearchTab: View {
  let store: TodayStore
  @Bindable var model: SearchModel
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.scenePhase) private var scenePhase
  @State private var path: [Route] = []
  @State private var searchPresented = false
  /// The last `model.token` this view acted on. The tab may not be mounted when
  /// a keyword is searched from Feed, so it catches up when it first appears.
  @State private var handledSearchToken = 0

  var body: some View {
    NavigationStack(path: $path) {
      content
        .safeAreaInset(edge: .top, spacing: 0) {
          // Search runs over the saved edition, so offline it says how old that is.
          if store.refreshFailed, store.feed != nil {
            OfflineBanner(savedAt: store.savedAt, lang: lang, identifier: "search-offline-note")
              .padding(.horizontal, Spacing.lg)
              .padding(.bottom, Spacing.sm)
          }
        }
        .background(Palette.background)
        .navigationTitle(lang == .vi ? "Tìm kiếm" : "Search")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(
          text: $model.query,
          isPresented: $searchPresented,
          placement: .toolbar,
          prompt: lang == .vi ? "Tìm từ khóa hoặc #thẻ" : "Search keywords or #tags"
        )
        .searchSuggestions { suggestions }
        .routeDestinations(lang: lang)
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .environment(\.storySurface, .search)
    .task { await store.refreshIfStale() }
    // A hashtag tapped elsewhere: leave the open story and show the results.
    // A task, not onChange: when the tab was never shown, `searchable` ignores
    // `isPresented` set while the view is still being attached, so the field
    // opens only after the first layout pass (the keyword menu in Feed).
    .task(id: model.token) {
      guard model.token != handledSearchToken else { return }
      handledSearchToken = model.token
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
    ForEach(store.suggestions(model.query, lang: lang), id: \.completion) { suggestion in
      Text(suggestion.kind == .topic ? Topic.label(suggestion.label, lang: lang) : suggestion.label)
        .searchCompletion(suggestion.completion)
        .accessibilityIdentifier("search-suggestion-\(suggestion.label)")
    }
  }

  @ViewBuilder private var content: some View {
    if let feed = store.feed {
      let query = model.query.trimmingCharacters(in: .whitespacesAndNewlines)
      if query.isEmpty {
        SearchLanding(feed: feed, lang: lang) { model.query = "#\($0)" }
      } else {
        let hits = store.search(query, lang: lang)
        let bilingual = prefsStore.prefs.bilingual
        SearchResultsPage(
          results: TodayStories.visible(hits, lang: lang, bilingual: bilingual),
          similar: TodayStories.visible(
            store.similar(query, lang: lang, to: hits), lang: lang, bilingual: bilingual),
          top: Array(TodayStories.today(feed, lang: lang, bilingual: bilingual).stories.prefix(10)),
          feed: feed, query: query, lang: lang,
          refresh: { await store.refresh() }, setQuery: { model.query = $0 })
      }
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.refresh() }
    } else {
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

/// Today's trending tags as coloured text, before anything is typed, then
/// the stories the Telegram channel in the reader's language posted as
/// trending in the last day, newest first, as the usual rows.
private struct SearchLanding: View {
  let feed: Feed
  let lang: Lang
  let pick: (String) -> Void

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    // The day and the brief's stories: just after midnight the new day alone has too few for a tag.
    let scope = TodayStories.scope(feed, lang: lang, bilingual: prefsStore.prefs.bilingual)
    let tags = TodayStories.tagChips(feed.trending, stories: scope)
    let trending = TrendingNow.stories(
      feed, lang: lang, bilingual: prefsStore.prefs.bilingual, since: .now.addingTimeInterval(-TrendingNow.todayWindow))
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        VStack(alignment: .leading, spacing: Spacing.md) {
          Text(lang == .vi ? "Trending hôm nay" : "Trending today")
            .font(.inter(13, .semibold, relativeTo: .footnote))
            .foregroundStyle(Palette.mutedForeground)
            .accessibilityAddTraits(.isHeader)
          if tags.isEmpty {
            Text(lang == .vi ? "Nhập từ khóa hoặc #thẻ để tìm tin." : "Type a keyword or #tag to find stories.")
              .font(.inter(15, relativeTo: .subheadline))
              .foregroundStyle(Palette.mutedForeground)
          } else {
            FlowLayout(spacing: Spacing.md) {
              ForEach(tags) { chip in
                Button { pick(chip.name) } label: {
                  Text("#\(chip.name)")
                    .font(.inter(17, .medium, relativeTo: .body))
                    .foregroundStyle(Palette.topic(Topic.color(forTag: chip.name)))
                    .padding(.vertical, 8)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("search-trending-\(chip.name)")
              }
            }
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Spacing.lg)
        .padding(.top, Spacing.lg)
        if !trending.isEmpty {
          SearchResultsList(
            title: lang == .vi ? "Tin trending hôm nay" : "Trending stories today",
            identifier: "search-trending-row", results: trending, neighbors: trending.map(\.id),
            learned: feed.learnedKeywords, lang: lang
          )
          .padding(.top, Spacing.xl)
        }
      }
      .padding(.bottom, Spacing.xxl)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("search-landing")
  }
}

/// The keyword, how many stories match, related tags, the results and the
/// stories close to them. With nothing close, today's top stories, so a search
/// never ends on a bare "No results".
private struct SearchResultsPage: View {
  let results: [TodayStory]
  let similar: [TodayStory]
  /// Today's stories in the feed's order, shown only when nothing matches or is close.
  let top: [TodayStory]
  let feed: Feed
  let query: String
  let lang: Lang
  let refresh: @MainActor () async -> Void
  let setQuery: (String) -> Void

  private var isTag: Bool { query.hasPrefix("#") }
  private var keywordColor: Color {
    if isTag { return Palette.topic(Topic.color(forTag: String(query.dropFirst()))) }
    return Palette.keyword(query)
  }

  /// Nothing matches and nothing is close: the page lists today's top stories.
  private var fallback: [TodayStory] { results.isEmpty && similar.isEmpty ? top : [] }

  var body: some View {
    if results.isEmpty && similar.isEmpty && top.isEmpty {
      ContentUnavailableView(
        lang == .vi ? "Không tìm thấy “\(query)”" : "No results for “\(query)”",
        systemImage: "magnifyingglass",
        description: Text(lang == .vi ? "Thử từ khóa khác." : "Try another keyword.")
      )
    } else {
      let items = results.map(\.item)
      let related = SearchInsights.related(results: items.isEmpty ? similar.map(\.item) : items, query: query)
      let ids = (results + similar + fallback).map(\.id)
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          VStack(alignment: .leading, spacing: Spacing.sm) {
            Text(isTag ? (lang == .vi ? "Thẻ" : "Tag") : (lang == .vi ? "Từ khóa" : "Keyword"))
              .font(.inter(13, .semibold, relativeTo: .footnote))
              .foregroundStyle(Palette.mutedForeground)
            Text(query)
              .font(.headline(30, .semibold, relativeTo: .title))
              .foregroundStyle(keywordColor)
              .accessibilityIdentifier("search-keyword")
            Text(
              items.isEmpty
                ? (lang == .vi ? "Không có tin khớp hoàn toàn" : "No exact match")
                : SearchInsights.countLine(SearchInsights.counts(results: items, feed: feed), lang: lang)
            )
              .font(.inter(14, relativeTo: .subheadline))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityIdentifier("search-count")
            if !related.isEmpty {
              FlowLayout(spacing: Spacing.md) {
                ForEach(Array(related.enumerated()), id: \.element) { index, tag in
                  Button { setQuery("#\(tag)") } label: {
                    Text("#\(tag)")
                      .font(.inter(15, .medium, relativeTo: .subheadline))
                      .foregroundStyle(Palette.topic(Topic.color(forTag: tag)))
                      .padding(.vertical, 6)
                      .contentShape(Rectangle())
                  }
                  .buttonStyle(.plain)
                  .accessibilityIdentifier("search-related-\(index + 1)")
                }
              }
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, Spacing.lg)
          .padding(.top, Spacing.md)
          .padding(.bottom, Spacing.lg)
          if !results.isEmpty {
            SearchResultsList(
              title: lang == .vi ? "\(results.count) kết quả" : "\(results.count) \(results.count == 1 ? "result" : "results")",
              identifier: "search-result", results: results, neighbors: ids, learned: feed.learnedKeywords, lang: lang)
          }
          if !similar.isEmpty {
            SearchResultsList(
              title: lang == .vi ? "Tin liên quan" : "Related stories",
              identifier: "search-similar", results: similar, neighbors: ids, learned: feed.learnedKeywords, lang: lang
            )
            .padding(.top, results.isEmpty ? 0 : Spacing.xxl)
          }
          if !fallback.isEmpty {
            SearchResultsList(
              title: lang == .vi ? "Tin nổi bật hôm nay" : "Top stories today",
              identifier: "search-top", results: fallback, neighbors: ids, learned: feed.learnedKeywords, lang: lang)
          }
        }
        .padding(.bottom, Spacing.xxl)
      }
      .scrollDismissesKeyboard(.interactively)
      .refreshable { await refresh() }
    }
  }
}

/// A titled list of stories, one row each. The old `SearchResultsView` stays in
/// RankedSection until Today drops it.
struct SearchResultsList: View {
  let title: String
  /// The rows are "\(identifier)-1", "-2" and so on.
  let identifier: String
  let results: [TodayStory]
  /// Every story on the page, for swiping from one to the next.
  let neighbors: [String]
  let learned: [String]
  let lang: Lang

  var body: some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      Text(title)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xs)
      ForEach(Array(results.enumerated()), id: \.element.id) { index, story in
        StoryRow(
          story: story, learned: learned, lang: lang, identifier: "\(identifier)-\(index + 1)",
          neighbors: neighbors)
      }
    }
  }
}
