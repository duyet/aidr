import AIDRKit
import SwiftUI

struct BriefTab: View {
  let lang: Lang
  let isSelected: Bool

  var body: some View {
    BriefTabContent(lang: lang, isSelected: isSelected).id(lang)
  }
}

private struct BriefTabContent: View {
  let lang: Lang
  let isSelected: Bool
  @State private var store: BriefStore
  @State private var timeline: BriefTimeline
  @State private var path = NavigationPath()
  @State private var hiddenIds: Set<String>
  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  init(lang: Lang, isSelected: Bool) {
    self.lang = lang
    self.isSelected = isSelected
    _store = State(initialValue: BriefStore(lang: lang))
    _timeline = State(
      initialValue: BriefTimeline(
        lang: lang,
        source: ArchiveBriefSource(client: .live(), lang: lang),
        withImages: BriefStore.imagesEnabled()))
    _hiddenIds = State(initialValue: ReadingMarks.shared.read.ids)
  }

  var body: some View {
    NavigationStack(path: $path) {
      content
        .animation(Motion.fade, value: store.feed == nil)
        .background(Palette.background)
        .toolbar(.hidden, for: .navigationBar)
        .routeDestinations(lang: lang)
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .task { await store.refresh() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await store.refresh() } }
    }
    .onChange(of: path.isEmpty) { _, empty in
      if empty { takeHidden() }
    }
    .onChange(of: ReadingMarks.shared.showRead) { _, _ in takeHidden() }
    .onChange(of: path.isEmpty, initial: true) { _, empty in appState.feedPageOpen = !empty }
  }

  private func takeHidden() {
    let ids = ReadingMarks.shared.read.ids
    if ids != hiddenIds { hiddenIds = ids }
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

  @ViewBuilder private var content: some View {
    let deck = store.deck
    if !deck.isEmpty {
      let shown = BriefReadFilter.apply(
        deck: deck, past: timeline.sections, read: hiddenIds, showRead: ReadingMarks.shared.showRead)
      BriefPager(
        flow: BriefFlow(deck: shown.deck, past: shown.past, tail: timeline.tail), lang: lang,
        learned: deck.learned, isFront: isSelected && path.isEmpty, offline: store.refreshFailed,
        updatedAt: store.feed?.updatedDate,
        readDays: store.readDays, readCounts: shown.read, numbers: shown.numbers,
        onFinished: { store.finish() },
        onArrive: { timeline.arrived(on: $0) }, onRetry: { timeline.retry() }
      )
      .onAppear { takeHidden() }
      .task(id: deck.date) {
        if let date = deck.date { timeline.start(after: date) }
      }
    } else if store.feed != nil {
      ContentUnavailableView(
        lang == .vi ? "Chưa có AI;DR tiếng Việt cho hôm nay." : "No AI;DR for today yet.",
        systemImage: "text.line.first.and.arrowtriangle.forward")
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.refresh() }
    } else {
      BrandLoadingView(lang: lang)
    }
  }
}
