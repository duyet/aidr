import AIDRKit
import SwiftUI
import UIKit

/// The story page, laid out like a magazine page: the picture whole over a
/// blurred copy of itself, a big tight headline, the AI;DR summary in a
/// readable measure, sources as cards, tags, and a calm glass action bar.
/// Loads from the disk cache first, so a revisit works offline.
struct StoryScreen: View {
  let id: String
  let lang: Lang

  @State private var store: StoryStore
  @Environment(AppState.self) private var appState
  @Environment(\.scenePhase) private var scenePhase

  init(id: String, lang: Lang) {
    self.id = id
    self.lang = lang
    _store = State(initialValue: StoryStore(id: id))
  }

  var body: some View {
    content
      .background(Palette.background)
      .navigationBarTitleDisplayMode(.inline)
      // The action bar takes the tab bar's place, so a story has one bottom bar.
      .toolbarVisibility(.hidden, for: .tabBar)
      .toolbar {
        ToolbarItem(placement: .primaryAction) {
          Button {
            appState.showSettings = true
          } label: {
            Text("Aa").font(.inter(16, .semibold, relativeTo: .body))
          }
          .accessibilityLabel(lang == .vi ? "Cỡ chữ và giao diện" : "Text size and look")
          .accessibilityIdentifier("story-aa")
        }
      }
      .modifier(ZoomDestination(storyID: id))
      .task { await store.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await store.refresh() } }
      }
  }

  @ViewBuilder private var content: some View {
    if let item = store.item {
      StoryContent(
        item: item, isComplete: store.isComplete, fetchedAt: store.fetchedAt, isOffline: store.isOffline,
        lang: lang, refresh: { await store.refresh() })
    } else if store.failed {
      ContentUnavailableView {
        Label(lang == .vi ? "Không tải được tin" : "Couldn't load the story", systemImage: "wifi.slash")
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

private struct StoryContent: View {
  let item: Item
  let isComplete: Bool
  let fetchedAt: Date?
  let isOffline: Bool
  let lang: Lang
  let refresh: () async -> Void

  @State private var hero: HeroState
  @State private var scroll = StoryScroll()
  @State private var copied = false
  @State private var web: StoryLink?
  @State private var composing = false

  /// The long side the hero is decoded at.
  private static let heroPixels = 1400

  init(
    item: Item, isComplete: Bool, fetchedAt: Date?, isOffline: Bool, lang: Lang,
    refresh: @escaping () async -> Void
  ) {
    self.item = item
    self.isComplete = isComplete
    self.fetchedAt = fetchedAt
    self.isOffline = isOffline
    self.lang = lang
    self.refresh = refresh
    // Paint the first frame from whatever size the rows already decoded, so the zoom lands on a picture.
    if let url = StoryDetail.safeURL(item.imageUrl) {
      let pipeline = ImagePipeline.shared
      let known = [Self.heroPixels, 900, 420].lazy.compactMap { pipeline.cached(url, maxPixel: $0) }.first
      _hero = State(initialValue: known.map { $0.isBlank ? HeroState.absent : HeroState.ready($0) } ?? HeroState.loading)
    } else {
      _hero = State(initialValue: .absent)
    }
  }

  private var headline: StoryHeadline? { StoryDetail.headline(item, lang: lang) }
  private var topic: TopicColor { Topic.color(forCategory: item.category) }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        heroBlock
        column
      }
    }
    // Only a pull past the top is tracked: the hero stretches, and scrolling down costs nothing.
    .onScrollGeometryChange(
      for: CGFloat.self, of: { min(0, $0.contentOffset.y + $0.contentInsets.top) }
    ) { _, offset in
      scroll.offset = offset
    }
    .refreshable { await refresh() }
    // Before the action bar: an identifier on a container replaces its children's.
    .accessibilityIdentifier("story-screen")
    .safeAreaInset(edge: .bottom) {
      StoryActionBar(
        item: item, lang: lang, headline: headline?.text ?? item.title,
        readSource: StoryDetail.safeURL(item.url).map { source in { web = StoryLink(url: source) } },
        shareImage: { composing = true }, copied: $copied)
    }
    .task(id: item.imageUrl) { await loadHero() }
    .fullScreenCover(item: $web) { link in
      StorySafariView(url: link.url).ignoresSafeArea()
    }
    .sheet(isPresented: $composing) {
      ShareComposer(content: cardContent, lang: lang)
    }
  }

  // MARK: Hero

  @ViewBuilder private var heroBlock: some View {
    if case .absent = hero {
      EmptyView()
    } else {
      let host = StoryDetail.publisherHost(StoryDetail.safeURL(item.url))
      StoryHero(
        state: hero, topic: topic, glyph: TopicGlyph.symbol(forCategory: item.category),
        caption: host.map { lang == .vi ? "Ảnh: \($0)" : "Image: \($0)" }, scroll: scroll)
    }
  }

  private func loadHero() async {
    guard let url = StoryDetail.safeURL(item.imageUrl) else {
      hero = .absent
      return
    }
    if let hit = ImagePipeline.shared.cached(url, maxPixel: Self.heroPixels) {
      hero = hit.isBlank ? .absent : .ready(hit)
      return
    }
    let loaded = await ImagePipeline.shared.load(url, maxPixel: Self.heroPixels)
    if Task.isCancelled { return }
    withAnimation(Motion.spring) {
      if let loaded, !loaded.isBlank {
        hero = .ready(loaded)
      } else if case .loading = hero {
        hero = .absent
      }
    }
  }

  // MARK: Text

  /// The reading column: headline, summary, sources, tags.
  private var column: some View {
    VStack(alignment: .leading, spacing: 0) {
      StoryHeader(item: item, isComplete: isComplete, fetchedAt: fetchedAt, isOffline: isOffline, lang: lang)
      StorySummary(item: item, isComplete: isComplete, lang: lang)
      sourcesBlock
      if !item.tags.isEmpty { StoryTags(tags: item.tags) }
    }
    .padding(.horizontal, Spacing.xl - 4)
    .padding(.top, Spacing.sm)
    .padding(.bottom, Spacing.xxl)
    .frame(maxWidth: 680, alignment: .leading)
    .frame(maxWidth: .infinity)
  }

  @ViewBuilder private var sourcesBlock: some View {
    let groups = StoryDetail.sources(item)
    if !groups.main.isEmpty || !groups.more.isEmpty {
      StorySourcesView(main: groups.main, more: groups.more, topic: topic, lang: lang) {
        web = StoryLink(url: $0)
      }
      .padding(.bottom, Spacing.xl)
    }
  }

  // MARK: Share card

  private var cardContent: ShareCardContent {
    let meta = StoryDetail.meta(item, lang: lang)
    var image: UIImage?
    if case .ready(let picture) = hero { image = picture.image }
    return ShareCardContent(
      topic: meta.topic, topicColor: meta.topicColor,
      dateLine: StoryDetail.dateLine(item, lang: lang) ?? "",
      headline: headline?.text ?? item.title, tags: item.tags,
      summary: StoryDetail.summaryText(item, lang: lang), image: image)
  }
}
