import AIDRKit
import SwiftUI
import UIKit

/// The story page, laid out like a magazine page: the picture whole over a
/// blurred copy of itself, a big tight headline, the AI;DR summary in a
/// readable measure, a share line, the sources, and tags.
/// Loads from the disk cache first, so a revisit works offline.
struct StoryScreen: View {
  let id: String
  let lang: Lang

  @State private var shownID: String
  @State private var store: StoryStore
  @State private var drag: CGFloat = 0
  @State private var pageWidth: CGFloat = 400
  /// The axis a drag picked on its first movement, kept until the finger lifts.
  @State private var dragAxis: Axis?
  /// True while a finger is down. A cancelled drag never calls onEnded; this resets it.
  @GestureState private var dragging = false
  @Environment(AppState.self) private var appState
  @Environment(\.scenePhase) private var scenePhase

  init(id: String, lang: Lang) {
    self.id = id
    self.lang = lang
    _shownID = State(initialValue: id)
    _store = State(initialValue: StoryStore(id: id))
  }

  var body: some View {
    content
      .offset(x: drag)
      .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { pageWidth = $0 }
      .simultaneousGesture(storySwipe)
      .onChange(of: dragging) { _, down in
        guard !down, dragAxis != nil else { return }
        dragAxis = nil
        withAnimation(.snappy) { drag = 0 }
      }
      .background(Palette.background)
      .navigationBarTitleDisplayMode(.inline)
      // A story reads full height: no tab bar and no bottom bar.
      .toolbarVisibility(.hidden, for: .tabBar)
      .modifier(ZoomDestination(storyID: id))
      .task { await store.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await store.refresh() } }
      }
      .accessibilityAction(named: Text(lang == .vi ? "Tin sau" : "Next story")) { turn(1) }
      .accessibilityAction(named: Text(lang == .vi ? "Tin trước" : "Previous story")) { turn(-1) }
  }

  /// A sideways drag moves along the list that opened this story; a vertical
  /// drag scrolls the page. The first movement picks the axis and the drag
  /// keeps it until the finger lifts: a sideways swipe freezes the scroll,
  /// and a scroll or a pull to refresh never slides the page.
  private var storySwipe: some Gesture {
    DragGesture(minimumDistance: 18, coordinateSpace: .local)
      .updating($dragging) { _, state, _ in state = true }
      .onChanged { value in
        let dx = value.translation.width
        let dy = value.translation.height
        if dragAxis == nil { dragAxis = abs(dx) > abs(dy) * 1.2 ? .horizontal : .vertical }
        guard dragAxis == .horizontal else { return }
        let step = dx < 0 ? 1 : -1
        let allowed = StoryNeighbors.adjacent(shownID, in: appState.storyIDs, step: step) != nil
        drag = allowed ? dx : dx * 0.15
      }
      .onEnded { value in
        let axis = dragAxis
        dragAxis = nil
        guard axis == .horizontal else { return }
        let dx = value.translation.width
        if dx <= -56 { turn(1) }
        else if dx >= 56 { turn(-1) }
        else { withAnimation(.snappy) { drag = 0 } }
      }
  }

  /// A page turn: the story leaves in the swipe's direction while the next
  /// one loads from the disk cache, then the next slides in from the other
  /// side. With motion off it swaps in place.
  private func turn(_ step: Int) {
    guard let next = StoryNeighbors.adjacent(shownID, in: appState.storyIDs, step: step) else {
      withAnimation(.snappy) { drag = 0 }
      return
    }
    let incoming = StoryStore(id: next)
    Task { await incoming.load() }
    let swap = {
      shownID = next
      store = incoming
    }
    guard Motion.enabled else {
      drag = 0
      swap()
      return
    }
    let out = -CGFloat(step) * pageWidth
    withAnimation(.easeIn(duration: 0.16)) {
      drag = out
    } completion: {
      var jump = Transaction()
      jump.disablesAnimations = true
      withTransaction(jump) {
        swap()
        drag = -out
      }
      withAnimation(.snappy(duration: 0.3)) { drag = 0 }
    }
  }

  @ViewBuilder private var content: some View {
    if let item = store.item {
      StoryContent(
        item: item, isComplete: store.isComplete, fetchedAt: store.fetchedAt, isOffline: store.isOffline,
        lang: lang, refresh: { await store.refresh() }
      )
      .scrollDisabled(dragAxis == .horizontal)
      .id(item.id)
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

  private var hasHero: Bool {
    if case .absent = hero { false } else { true }
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        heroBlock
        column
      }
    }
    // The picture runs up under the status bar and the navigation bar, so a
    // story opens full bleed. With no picture the headline stays below them.
    .ignoresSafeArea(.container, edges: hasHero ? Edge.Set.top : [])
    .toolbarBackgroundVisibility(hasHero ? .hidden : .automatic, for: .navigationBar)
    .aidrHeroUnderBar(hasHero)
    // Only a pull past the top is tracked: the hero stretches, and scrolling down costs nothing.
    .onScrollGeometryChange(
      for: CGFloat.self, of: { min(0, $0.contentOffset.y + $0.contentInsets.top) }
    ) { _, offset in
      scroll.offset = offset
    }
    .refreshable { await refresh() }
    .accessibilityIdentifier("story-screen")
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
        state: hero, glyph: TopicGlyph.symbol(forCategory: item.category),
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
      StoryActions(
        item: item, lang: lang, headline: headline?.text ?? item.title,
        readSource: { web = StoryLink(url: StoryShare.page(item, lang: lang)) },
        shareImage: { composing = true }
      )
      .padding(.bottom, Spacing.md)
      sourcesBlock
      if !item.tags.isEmpty { StoryTags(tags: item.tags) }
      StoryReadNext(currentID: item.id, lang: lang)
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
      StorySourcesView(main: groups.main, more: groups.more, lang: lang) {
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

/// The next stories in the list that opened this one, from the cached feed,
/// as flat rows with a thumbnail when the story has one. Read once per story,
/// not on every redraw.
private struct StoryReadNext: View {
  let currentID: String
  let lang: Lang

  @Environment(AppState.self) private var appState
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @State private var stories: [TodayStory] = []
  @State private var learned: [String] = []

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if !stories.isEmpty {
        Text(lang == .vi ? "ĐỌC TIẾP" : "READ NEXT")
          .font(.mono(11, weight: .semibold))
          .tracking(1.1)
          .foregroundStyle(Palette.mutedForeground)
          .padding(.top, Spacing.xl)
          .padding(.bottom, Spacing.xs)
          .accessibilityAddTraits(.isHeader)
        ForEach(Array(stories.enumerated()), id: \.element.id) { index, story in
          StoryRow(
            story: story, learned: learned, lang: lang, identifier: "read-next-\(index + 1)",
            place: "read-next",
            neighbors: appState.storyIDs.contains(story.id) ? appState.storyIDs : stories.map(\.id)
          )
          // The rows bring their own gutter; the column already has one.
          .padding(.horizontal, -Spacing.lg)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-read-next")
    // A plain push: the zoom origin belongs to the row that opened this story.
    .environment(\.storyOpener, nil)
    .task(id: "\(currentID)|\(lang.rawValue)|\(prefsStore.prefs.bilingual)") { load() }
  }

  private func load() {
    guard let feed = ContentClient.live.cachedFeed()?.value else {
      stories = []
      return
    }
    let ordered = feed.days.flatMap {
      TodayStories.visible($0.items, lang: lang, bilingual: prefsStore.prefs.bilingual)
    }
    let byID = Dictionary(ordered.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    let ids = appState.storyIDs
    let after = ids.firstIndex(of: currentID).map { Array(ids[($0 + 1)...].prefix(3)) } ?? []
    var picked = after.compactMap { byID[$0] }
    if picked.count < 3 {
      let taken = Set(picked.map(\.id) + [currentID])
      picked += ordered.filter { !taken.contains($0.id) }.prefix(3 - picked.count)
    }
    stories = picked
    learned = feed.learnedKeywords
  }
}
