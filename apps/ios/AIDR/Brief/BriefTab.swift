import AIDRKit
import SwiftUI

/// The Feed tab: today's digest as a swipeable brief, then older days, one
/// after another, for as long as the reader keeps going.
///
/// The store and the timeline are built for one language, so a change of
/// language in Settings gives the tab a new identity: it starts over from the
/// saved edition in the new language instead of keeping the old headlines.
struct BriefTab: View {
  let lang: Lang

  var body: some View {
    BriefTabContent(lang: lang).id(lang)
  }
}

private struct BriefTabContent: View {
  let lang: Lang
  @State private var store: BriefStore
  @State private var timeline: BriefTimeline
  @State private var path = NavigationPath()
  @Environment(\.scenePhase) private var scenePhase

  init(lang: Lang) {
    self.lang = lang
    _store = State(initialValue: BriefStore(lang: lang))
    _timeline = State(
      initialValue: BriefTimeline(
        lang: lang,
        source: ArchiveBriefSource(client: .live(), lang: lang),
        withImages: BriefStore.imagesEnabled()))
  }

  var body: some View {
    NavigationStack(path: $path) {
      content
        .background(Palette.background)
        .toolbar(.hidden, for: .navigationBar)
        .routeDestinations(lang: lang)
    }
    // Read more sets the story list first, then pushes, so the story screen
    // opens on the full list and never on a placeholder page.
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .task { await store.refresh() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await store.refresh() } }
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

  @ViewBuilder private var content: some View {
    let deck = store.deck
    if !deck.isEmpty {
      BriefPager(
        flow: BriefFlow(deck: deck, past: timeline.sections, tail: timeline.tail), lang: lang,
        learned: deck.learned, offline: store.refreshFailed, updatedAt: store.feed?.updatedDate,
        readDays: store.readDays, onFinished: { store.finish() },
        onArrive: { timeline.arrived(on: $0) }, onRetry: { timeline.retry() }
      )
      .task(id: deck.date) {
        if let date = deck.date { timeline.start(after: date) }
      }
    } else if store.feed != nil {
      ContentUnavailableView(
        lang == .vi ? "Chưa có AI;DR tiếng Việt cho hôm nay." : "No AI;DR for today yet.",
        systemImage: "text.line.first.and.arrowtriangle.forward")
    } else if store.refreshFailed {
      ContentUnavailableView {
        Label(lang == .vi ? "Không tải được" : "Couldn't load", systemImage: "wifi.slash")
      } description: {
        Text(lang == .vi ? "Kiểm tra kết nối rồi thử lại." : "Check your connection and try again.")
      } actions: {
        Button(lang == .vi ? "Thử lại" : "Try again") { Task { await store.refresh() } }
          .aidrGlassButton(prominent: true)
      }
    } else {
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}
