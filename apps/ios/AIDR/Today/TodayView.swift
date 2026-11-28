import AIDRKit
import SwiftUI

struct TodayView: View {
  @Bindable var store: TodayStore
  let lang: Lang

  @Environment(AppState.self) private var appState
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.scenePhase) private var scenePhase
  @State private var path: [Route] = []
  @Namespace private var zoomSpace
  @State private var zoomOrigin: String?

  var body: some View {
    NavigationStack(path: $path) {
      content
        .background(Palette.background)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { masthead }
        .searchable(
          text: $store.query,
          placement: .navigationBarDrawer(displayMode: .always),
          prompt: lang == .vi ? "Tìm trong tin đã tải" : "Search stories"
        )
        .routeDestinations(lang: lang)
    }
    .environment(\.storyZoom, StoryZoom(namespace: zoomSpace, origin: $zoomOrigin))
    .environment(\.storyOpener, StoryOpener { route, origin in
      zoomOrigin = origin
      push(route)
    })
    .task { await store.refreshIfStale() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await store.refreshIfStale() } }
    }
    // A notification tap sets pendingStoryID; open that story here.
    .onChange(of: appState.pendingStoryID, initial: true) { _, id in
      guard let id else { return }
      zoomOrigin = nil
      path.append(.story(id: id))
      appState.pendingStoryID = nil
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
    .sharedBackgroundVisibility(.hidden)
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
            store.index.search(store.query), lang: lang, bilingual: prefsStore.prefs.bilingual),
          query: store.query, learned: feed.learnedKeywords, lang: lang,
          refresh: { await store.refresh() })
      }
    } else if store.refreshFailed {
      ContentUnavailableView {
        Label(lang == .vi ? "Không tải được" : "Couldn't load", systemImage: "wifi.slash")
      } description: {
        Text(lang == .vi ? "Kiểm tra kết nối rồi thử lại." : "Check your connection and try again.")
      } actions: {
        Button(lang == .vi ? "Thử lại" : "Try again") { Task { await store.refresh() } }
          .buttonStyle(.glassProminent)
      }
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

  var body: some View {
    let today = TodayStories.today(feed, lang: lang, bilingual: prefsStore.prefs.bilingual)
    let chips = TodayStories.chips(today.stories)
    let tags = TodayStories.tagChips(feed.trending, stories: today.stories)
    // A filter that left the feed on refresh no longer applies.
    let category = chips.contains { TodayStories.sameCategory($0.name, store.category) } ? store.category : nil
    let tag = tags.contains { $0.name == store.tag } ? store.tag : nil
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if refreshFailed { OfflineNote(lang: lang, savedAt: savedAt ?? store.freshAt) }
        if let date = today.date, let heading = TodayFormat.dayHeading(date, lang: lang) {
          // "updated 9m ago" ticks every minute, counted from the last fetch
          // this phone made, not from the server's clock.
          TimelineView(.everyMinute) { context in
            DayHeader(
              heading: heading,
              summary: TodayFormat.summary(
                count: today.stories.count, updatedAt: store.freshAt ?? feed.updatedDate, now: context.date,
                lang: lang)
            )
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.top, Spacing.xs)
        }
        CategoryChips(chips: chips, total: today.stories.count, selected: $store.category, lang: lang)
          .padding(.top, Spacing.md)
        if !tags.isEmpty {
          TagChips(chips: tags, selected: $store.tag, lang: lang)
        }
        DigestSection(store: store, feed: feed, lang: lang, category: category, tag: tag)
          .id("digest")
          .padding(.top, Spacing.md)
        RankedSection(
          stories: TodayStories.filter(today.stories, category: category, tag: tag),
          filtered: category != nil || tag != nil, learned: feed.learnedKeywords, lang: lang
        )
        .padding(.top, Spacing.xl)
      }
      .padding(.bottom, Spacing.xxl)
    }
    .refreshable { await refresh() }
  }
}

private struct OfflineNote: View {
  let lang: Lang
  let savedAt: Date?

  var body: some View {
    Label(
      TodayFormat.offlineNote(savedAt: savedAt, lang: lang),
      systemImage: "wifi.slash"
    )
    .font(.inter(12.5, .medium, relativeTo: .caption))
    .foregroundStyle(Palette.mutedForeground)
    .padding(.horizontal, Spacing.lg)
    .padding(.bottom, Spacing.sm)
    .accessibilityIdentifier("offline-note")
  }
}

/// "AI;DR", then "Thứ Bảy, 28 thg 11, 2026" and, under it, "36 tin · cập nhật 9 phút trước".
private struct DayHeader: View {
  let heading: String
  let summary: String

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 6) {
        Circle().fill(Palette.signal).frame(width: 6, height: 6)
        Text("AI;DR")
          .font(.mono(11, weight: .semibold))
          .tracking(1.1)
          .foregroundStyle(Palette.accent)
      }
      Text(heading)
        .font(.headline(28, .bold, relativeTo: .title))
        .tracking(-0.6)
        .lineLimit(2)
        .minimumScaleFactor(0.8)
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
      .background(Palette.signal, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
      .accessibilityHidden(true)
  }
}
