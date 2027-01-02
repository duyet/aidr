import AIDRKit
import SwiftUI
import UIKit

struct StoryScreen: View {
  let id: String
  let lang: Lang

  @State private var shownID: String?
  @State private var parked: String
  @State private var ids: [String]
  @State private var chrome = StoryChrome()
  @State private var rising: String?
  @State private var pulled: Route?
  @Environment(AppState.self) private var appState

  init(id: String, lang: Lang, list: [String] = []) {
    self.id = id
    self.lang = lang
    _shownID = State(initialValue: id)
    _parked = State(initialValue: id)
    _ids = State(initialValue: Self.pages(list, opening: id))
  }

  static func pages(_ list: [String], opening id: String) -> [String] {
    var seen = Set<String>()
    let unique = list.filter { seen.insert($0).inserted }
    // Opening a story outside the list keeps the list after it, or every
    // other read-next story would be unreachable.
    return unique.contains(id) ? unique : [id] + unique
  }

  private var focus: String { shownID ?? parked }

  private var nearIDs: Set<String> {
    guard let index = ids.firstIndex(of: focus) else { return [focus] }
    let lower = ids.index(index, offsetBy: -1, limitedBy: ids.startIndex) ?? ids.startIndex
    let upper = ids.index(index, offsetBy: 1, limitedBy: ids.index(before: ids.endIndex)) ?? index
    return Set(ids[lower...upper])
  }

  var body: some View {
    GeometryReader { geo in
      let height = max(geo.size.height, 1)
      ZStack(alignment: .top) {
        storyPager
          .frame(width: geo.size.width, height: height)
          .offset(y: rising == nil ? 0 : -height)
          .accessibilityHidden(rising != nil)
        if let rising {
          StoryPage(
            id: rising, lang: lang, isCurrent: true, countsAsOpen: false, chrome: chrome, openNext: openNext)
            .frame(width: geo.size.width, height: height)
            .transition(.move(edge: .bottom))
        }
      }
      .frame(width: geo.size.width, height: height, alignment: .top)
      .clipped()
    }
    .onChange(of: shownID) { _, next in
      if let next { parked = next }
    }
    .onChange(of: appState.storyIDs) { _, list in adopt(list) }
    .background(StoryPopGate(allowsEdgePop: ids.first == focus))
    .ignoresSafeArea(.container, edges: .top)
    .background(Palette.background)
    .navigationBarTitleDisplayMode(.inline)
    .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
    .aidrClearTopBar()
    .overlay(alignment: .top) {
      ZStack(alignment: .top) {
        if !chrome.heroUnderBar { StoryBarBackdrop().transition(.opacity) }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .ignoresSafeArea(.container, edges: .top)
      .allowsHitTesting(false)
      .animation(Motion.quick, value: chrome.heroUnderBar)
    }
    .navigationDestination(item: $pulled) { RouteDestination(route: $0, lang: lang) }
    .accessibilityAction(named: Text(lang == .vi ? "Tin sau" : "Next story")) { turn(1) }
    .accessibilityAction(named: Text(lang == .vi ? "Tin trước" : "Previous story")) { turn(-1) }
  }

  private var storyPager: some View {
    ScrollViewReader { proxy in
      ScrollView(.horizontal) {
        HStack(spacing: 0) {
          ForEach(ids, id: \.self) { storyID in
            Group {
              if nearIDs.contains(storyID) {
                StoryPage(id: storyID, lang: lang, isCurrent: storyID == focus, chrome: chrome, openNext: openNext)
              } else {
                Palette.background
              }
            }
            .containerRelativeFrame(.horizontal)
            .id(storyID)
          }
        }
        .scrollTargetLayout()
      }
      .scrollTargetBehavior(.paging)
      .scrollPosition(id: $shownID)
      .scrollIndicators(.hidden)
      .onAppear { reveal(proxy) }
      .onChange(of: ids) { _, _ in reveal(proxy) }
    }
  }

  /// A hard pull at the end of a story lifts this page away and brings the next one up from the bottom.
  private func openNext(_ next: String, neighbors: [String]) {
    appState.storyIDs = neighbors
    var pages = Self.pages(neighbors, opening: focus)
    if !pages.contains(next) {
      if let index = pages.firstIndex(of: focus) {
        pages.insert(next, at: pages.index(after: index))
      } else {
        pages.append(next)
      }
    }
    let landed = pages
    guard Motion.enabled else {
      ids = landed
      shownID = next
      return
    }
    withAnimation(.spring(response: 0.46, dampingFraction: 0.9)) {
      rising = next
    } completion: {
      Task { @MainActor in
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
          ids = landed
          shownID = next
          rising = nil
        }
      }
    }
  }

  private func adopt(_ list: [String]) {
    guard ids == [id], focus == id else { return }
    let next = Self.pages(list, opening: id)
    if next != ids { ids = next }
  }

  private func reveal(_ proxy: ScrollViewProxy) {
    let target = focus
    scroll(proxy, to: target)
    Task { @MainActor in scroll(proxy, to: target) }
  }

  private func scroll(_ proxy: ScrollViewProxy, to target: String) {
    var transaction = Transaction()
    transaction.disablesAnimations = true
    withTransaction(transaction) { proxy.scrollTo(target, anchor: .leading) }
  }

  private func turn(_ step: Int) {
    guard let next = StoryNeighbors.adjacent(focus, in: ids, step: step) else { return }
    if Motion.enabled {
      withAnimation(.snappy) { shownID = next }
    } else {
      shownID = next
    }
  }
}

enum StoryHeroBar {
  static let barBottom: CGFloat = 116
  static let backdropHeight = barBottom + 12

  static func covers(scrolled: CGFloat, heroHeight: CGFloat) -> Bool {
    heroHeight <= 0 || scrolled < heroHeight - barBottom
  }
}

private struct StoryBarBackdrop: View {
  var body: some View {
    LinearGradient(
      stops: [
        .init(color: Palette.background, location: 0),
        .init(color: Palette.background.opacity(0.9), location: 0.75),
        .init(color: Palette.background.opacity(0), location: 1),
      ],
      startPoint: .top, endPoint: .bottom
    )
    .frame(height: StoryHeroBar.backdropHeight)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

@MainActor
@Observable
final class StoryChrome {
  var heroUnderBar = false
}

/// Held in `@State` as a class so updating it during a scroll does not invalidate the page.
private final class ReadCursor {
  var step = 0
}

/// One geometry sample per frame. The action runs only when this value changes.
private struct StoryScrollSample: Equatable {
  var covers: Bool
  var pull: CGFloat
  var end: CGFloat
  var step: Int
}

private struct StoryPage: View {
  let id: String
  let lang: Lang
  let isCurrent: Bool
  /// The rising page loads as current, but the pager's page is the one that
  /// counts as opened: marking here too would count the open twice.
  let countsAsOpen: Bool
  let chrome: StoryChrome
  let openNext: @MainActor (String, [String]) -> Void

  @State private var store: StoryStore
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.storySurface) private var surface

  init(
    id: String, lang: Lang, isCurrent: Bool, countsAsOpen: Bool = true, chrome: StoryChrome,
    openNext: @escaping @MainActor (String, [String]) -> Void
  ) {
    self.openNext = openNext
    self.id = id
    self.lang = lang
    self.isCurrent = isCurrent
    self.countsAsOpen = countsAsOpen
    self.chrome = chrome
    _store = State(initialValue: StoryStore(id: id))
  }

  var body: some View {
    content
      .task { await store.load() }
      .onChange(of: isCurrent, initial: true) { _, current in
        if current, countsAsOpen {
          ReadingMarks.shared.markRead(id)
          track(.storyOpen(surface))
          AnalyticsClient.shared.abReached(.story)
          AnalyticsClient.shared.storyOpened(id)
        }
      }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active, isCurrent { Task { await store.refresh() } }
      }
      .accessibilityHidden(!isCurrent)
  }

  @ViewBuilder private var content: some View {
    if let item = store.item {
      StoryContent(
        item: item, isComplete: store.isComplete, fetchedAt: store.fetchedAt, isOffline: store.isOffline,
        lang: lang, isCurrent: isCurrent, chrome: chrome, openNext: openNext
      )
      .id(item.id)
    } else if store.missing {
      ContentUnavailableView(
        lang == .vi ? "Tin này không còn nữa" : "This story is no longer available",
        systemImage: "newspaper",
        description: Text(lang == .vi ? "Có thể tin đã bị gỡ." : "It may have been taken down."))
    } else if store.failed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.refresh() }
    } else {
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

private struct HeroLoadKey: Equatable {
  let sources: [URL]
  let hasVideo: Bool
  let isCurrent: Bool
}

private struct StoryContent: View {
  let item: Item
  let isComplete: Bool
  let fetchedAt: Date?
  let isOffline: Bool
  let lang: Lang
  let isCurrent: Bool
  let chrome: StoryChrome
  let openNext: @MainActor (String, [String]) -> Void

  @Environment(AppState.self) private var appState
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.storyOpener) private var opener
  @Environment(\.dismiss) private var dismiss
  @Environment(\.horizontalSizeClass) private var widthClass
  @Environment(\.dynamicTypeSize) private var typeSize
  @State private var showingWhy = false
  @State private var readNext: [String] = []
  @State private var openedNext = false
  @State private var hero: HeroState
  @State private var heroURL: URL?
  @State private var heroHeight: CGFloat = 0
  @State private var heroCoversBar = true
  @State private var scroll = StoryScroll()
  @State private var web: StoryLink?
  @State private var composing = false
  @State private var showingSources = false
  @State private var contributing = false
  @State private var showingMedia = false
  @State private var reportNote: StoryReportNote?
  @Namespace private var pictureZoom
  @State private var chosen: Lang?
  /// A class on purpose. Writing the step during a scroll must not redraw the page.
  @State private var readCursor = ReadCursor()
  @State private var modelReleaseID: String?

  init(
    item: Item, isComplete: Bool, fetchedAt: Date?, isOffline: Bool, lang: Lang,
    isCurrent: Bool, chrome: StoryChrome, openNext: @escaping @MainActor (String, [String]) -> Void
  ) {
    self.openNext = openNext
    self.item = item
    self.isComplete = isComplete
    self.fetchedAt = fetchedAt
    self.isOffline = isOffline
    self.lang = lang
    self.isCurrent = isCurrent
    self.chrome = chrome
    let empty: HeroState = StoryDetail.videos(item).isEmpty ? .absent : .loading
    if let url = StoryDetail.heroSources(item).first {
      let pipeline = ImagePipeline.shared
      let known = [ImagePipeline.hero, 900, 420, 288].lazy.compactMap { pipeline.cached(url, maxPixel: $0) }.first
      _hero = State(initialValue: known.map { $0.isBlank ? empty : HeroState.ready($0) } ?? HeroState.loading)
      _heroURL = State(initialValue: known.flatMap { $0.isBlank ? nil : url })
    } else {
      _hero = State(initialValue: empty)
    }
  }

  private var textLang: Lang {
    if let chosen, StoryDetail.hasText(item, lang: chosen) { return chosen }
    guard lang == .vi else { return .en }
    return StoryDetail.hasText(item, lang: .vi) || !StoryDetail.hasText(item, lang: .en) ? .vi : .en
  }

  private var headline: StoryHeadline? { StoryDetail.headline(item, lang: textLang) }

  private var heroPicture: PipelineImage? {
    if case .ready(let picture) = hero { picture } else { nil }
  }

  private var hasHero: Bool {
    if case .absent = hero { false } else { true }
  }

  private var heroUnderBar: Bool { hasHero && heroCoversBar && !framed }

  private var framed: Bool { DeviceName.isPad && widthClass == .regular }

  private var hasVideo: Bool { !StoryDetail.videos(item).isEmpty }

  private var heroLoadKey: HeroLoadKey {
    HeroLoadKey(sources: StoryDetail.heroSources(item), hasVideo: hasVideo, isCurrent: isCurrent)
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        heroBlock
        column
      }
      .aidrReadingColumn()
      .background(StoryTabBarScrollTarget(isCurrent: isCurrent))
    }
    .ignoresSafeArea(.container, edges: .top)
    .scrollBounceBehavior(.always, axes: .vertical)
    .aidrNoBottomEdge()
    .toolbar { languageToolbar }
    .onChange(of: [isCurrent, heroUnderBar], initial: true) { _, _ in
      if isCurrent { chrome.heroUnderBar = heroUnderBar }
    }
    .onScrollGeometryChange(for: StoryScrollSample.self) { [heroHeight] geometry in
      let scrolled = geometry.contentOffset.y + geometry.contentInsets.top
      let past = StoryPull.overscroll(
        offsetY: geometry.contentOffset.y, contentHeight: geometry.contentSize.height,
        containerHeight: geometry.containerSize.height, topInset: geometry.contentInsets.top,
        bottomInset: geometry.contentInsets.bottom)
      return StoryScrollSample(
        covers: StoryHeroBar.covers(scrolled: scrolled, heroHeight: heroHeight),
        pull: min(0, past),
        end: max(0, past),
        step: ContinueReading.step(
          offsetY: scrolled, contentHeight: geometry.contentSize.height, containerHeight: geometry.containerSize.height)
      )
    } action: { _, sample in
      // Same-value writes still notify observers, which would redraw the hero and the text mid-scroll.
      if scroll.offset != sample.pull { scroll.offset = sample.pull }
      if scroll.endPull != sample.end { scroll.endPull = sample.end }
      if isCurrent { readCursor.step = sample.step }
      if heroCoversBar != sample.covers { heroCoversBar = sample.covers }
    }
    .onScrollPhaseChange { old, new in
      let dragging = new == .interacting
      if scroll.dragging != dragging { scroll.dragging = dragging }
      if isCurrent, new == .idle { ContinueMarks.shared.record(item.id, step: readCursor.step) }
      if old == .interacting, new != .interacting, isCurrent, !openedNext, StoryPull.opens(scroll.endPull) {
        openedNext = openReadNext()
      }
    }
    .onDisappear {
      if isCurrent { ContinueMarks.shared.record(item.id, step: readCursor.step) }
    }
    .task(id: isCurrent ? item.id : "") {
      guard isCurrent else { return }
      let content = ContentClient.live
      let titles = [item.title, item.titleVi].compactMap { $0 }
      if let page = content.cachedModelReleases(lang)?.value,
        let id = page.releaseID(story: item.id) ?? page.releaseID(naming: titles)
      {
        modelReleaseID = id
        return
      }
      if let page = try? await content.modelReleases(lang).value {
        modelReleaseID = page.releaseID(story: item.id) ?? page.releaseID(naming: titles)
      }
    }
    .overlay(alignment: .bottom) {
      if !readNext.isEmpty { StoryPullHint(scroll: scroll, lang: lang) }
    }
    .overlay(alignment: .bottom) {
      if let reportNote {
        StoryReportToast(note: reportNote, lang: lang)
          .padding(.bottom, Spacing.xl)
          .transition(.move(edge: .bottom).combined(with: .opacity))
      }
    }
    .task(id: reportNote) {
      guard reportNote != nil else { return }
      try? await Task.sleep(for: .seconds(2.6))
      withAnimation(Motion.quick) { reportNote = nil }
    }
    .accessibilityIdentifier("story-screen")
    .task(id: heroLoadKey) { await loadHero() }
    .fullScreenCover(item: $web) { link in
      StorySafariView(url: link.url)
    }
    .sheet(isPresented: $composing) {
      ShareComposer(content: cardContent, lang: lang)
    }
    .sheet(isPresented: $contributing) { ContributeSheet(lang: lang) }
    .alert(lang == .vi ? "Vì sao có tin này?" : "Why this story?", isPresented: $showingWhy) {
      Button(lang == .vi ? "Bớt tin kiểu này" : "Show less like this") { showLess() }
      Button(lang == .vi ? "Đóng" : "Close", role: .cancel) {}
    } message: {
      Text(whyLine)
    }
    .sheet(isPresented: $showingSources) {
      let groups = StoryDetail.sources(item)
      StorySourcesSheet(main: groups.main, more: groups.more, lang: lang) { recordOriginal() }
    }
    .fullScreenCover(isPresented: $showingMedia) {
      let media = StoryDetail.media(item)
      StoryGallery(
        media: media, start: StoryDetail.startPage(media, hero: heroURL), lang: lang, transition: pictureZoom)
    }
  }

  private func openMedia() {
    guard !StoryDetail.media(item).isEmpty else { return }
    var transaction = Transaction()
    transaction.disablesAnimations = !Motion.enabled
    withTransaction(transaction) { showingMedia = true }
  }

  /// True when a page was actually opened, so a pull with nothing to open does
  /// not latch `openedNext` and stop every later pull.
  @discardableResult private func openReadNext() -> Bool {
    guard let next = readNext.first else { return false }
    openNext(next, appState.storyIDs.contains(next) ? appState.storyIDs : readNext)
    return true
  }

  // MARK: Hero

  @ViewBuilder private var heroBlock: some View {
    if case .absent = hero {
      Color.clear.frame(height: StoryHeroBar.backdropHeight)
    } else {
      let media = StoryDetail.media(item)
      let count = media.count
      StoryHero(
        state: hero, glyph: TopicGlyph.symbol(forCategory: item.category), scroll: scroll,
        hasVideo: hasVideo, count: count,
        countLabel: lang == .vi ? "\(count) ảnh và video" : "\(count) items",
        openLabel: openLabel(media),
        creditLift: creditText != nil, framed: framed, showsBadge: !typeSize.isAccessibilitySize,
        open: openMedia, transition: pictureZoom)
      .overlay(alignment: .bottomTrailing) {
        if typeSize.isAccessibilitySize {
          stackedNotes(count: count)
        } else {
          imageCredit
        }
      }
      .onGeometryChange(for: CGFloat.self, of: { proxy in proxy.size.height }, action: { height in heroHeight = height })
      .contextMenu {
        if !reportableMedia.isEmpty { reportButton(reportableMedia) }
      }
      .padding(.horizontal, framed ? Spacing.xl - 4 : 0)
      .padding(.top, framed ? StoryHeroBar.barBottom : 0)
      .padding(.bottom, framed ? Spacing.sm : 0)
    }
  }

  private func openLabel(_ media: [StoryMedia]) -> String {
    let start = StoryDetail.startPage(media, hero: heroURL)
    if media.indices.contains(start), media[start].isVideo { return lang == .vi ? "Phát video" : "Play video" }
    if hasVideo { return lang == .vi ? "Xem ảnh và video" : "Open pictures and videos" }
    return lang == .vi ? "Xem ảnh" : "Open picture"
  }

  private func loadHero() async {
    for url in StoryDetail.heroSources(item) {
      if let hit = ImagePipeline.shared.cached(url, maxPixel: ImagePipeline.hero) {
        if hit.isBlank { continue }
        hero = .ready(hit)
        heroURL = url
        return
      }
      let loaded = await ImagePipeline.shared.load(url, maxPixel: ImagePipeline.hero, constrainedAccess: isCurrent)
      if Task.isCancelled { return }
      if let loaded, !loaded.isBlank {
        heroURL = url
        withAnimation(Motion.spring) { hero = .ready(loaded) }
        return
      }
    }
    if case .ready = hero { return }
    withAnimation(Motion.spring) { hero = hasVideo ? .loading : .absent }
  }

  // MARK: Text

  private var column: some View {
    VStack(alignment: .leading, spacing: 0) {
      StoryHeader(
        item: item, isComplete: isComplete, fetchedAt: fetchedAt, isOffline: isOffline, lang: lang,
        textLang: textLang, scroll: scroll)
      StorySummary(
        item: item, isComplete: isComplete, lang: textLang,
        length: prefsStore.prefs.summaryLength, scroll: scroll)
      tagsAndModel
      StoryAgentEntry(storyID: item.id, lang: lang, isCurrent: isCurrent)
      actions
      StoryReadNext(currentID: item.id, lang: lang, ids: $readNext)
    }
    .padding(.horizontal, Spacing.xl - 4)
    .padding(.top, Spacing.sm)
    .padding(.bottom, Spacing.xxl)
    .frame(maxWidth: ReadingMeasure.column, alignment: .leading)
    .frame(maxWidth: .infinity)
  }

  /// The tag sits on the left and the model page on the right of one row. Two rows wasted a strip of the story.
  /// At accessibility text sizes the two do not fit side by side, so the model page goes under the tags.
  @ViewBuilder private var tagsAndModel: some View {
    let hasTags = !item.tags.isEmpty
    let hasModel = modelReleaseID != nil && opener != nil
    if hasTags && hasModel && !typeSize.isAccessibilitySize {
      HStack(alignment: .center, spacing: Spacing.md) {
        StoryTags(tags: item.tags)
          .frame(maxWidth: .infinity, alignment: .leading)
        modelPageLink
      }
      .padding(.bottom, Spacing.md)
    } else {
      if hasTags { StoryTags(tags: item.tags).padding(.bottom, Spacing.md) }
      modelPageLink
    }
  }

  /// The menu also has this. The story itself had no way to the model page.
  @ViewBuilder private var modelPageLink: some View {
    if let modelReleaseID, let opener {
      Button {
        opener.open(.modelRelease(id: modelReleaseID))
      } label: {
        HStack(spacing: 4) {
          Image(systemName: "cube")
          Text(lang == .vi ? "Trang model" : "Model page")
          Image(systemName: "arrow.up.right").font(.system(size: 11, weight: .bold))
        }
        .font(.inter(15, .semibold, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("story-model-link")
    }
  }

  private var actions: some View {
    StoryActions(
      item: item, lang: lang, textLang: textLang, headline: headline?.text ?? item.title,
      sourceCount: StoryDetail.sourceCount(item),
      readSource: {
        recordOriginal()
        web = StoryLink(url: StoryDetail.safeURL(item.url) ?? StoryShare.page(item, lang: textLang))
      },
      readPage: {
        track(.openAidrPage)
        web = StoryLink(url: StoryShare.page(item, lang: textLang))
      },
      showSources: { showingSources = true },
      shareImage: {
        track(.share(.image))
        composing = true
      },
      suggest: { contributing = true },
      why: { showingWhy = true },
      showLess: { showLess() },
      hide: { hideStory() },
      reportMedia: reportAction,
      modelReleaseID: modelReleaseID
    )
  }

  private func recordOriginal() {
    track(.readOriginal)
    LearnedTaste.shared.record(.open, item)
  }

  // MARK: Taste

  private var whyLine: String {
    let placed = Taste.tier(
      item, interests: prefsStore.prefs.interests, profile: LearnedTaste.shared.profile, day: Taste.day(Date()))
    return TasteCopy.why(placed.reason, lang: lang)
  }

  private func showLess() {
    LearnedTaste.shared.record(.less, item)
    withAnimation(Motion.quick) { reportNote = .less }
    AccessibilityNotification.Announcement(StoryReportNote.less.text(lang)).post()
  }

  private func hideStory() {
    LearnedTaste.shared.record(.hide, item)
    dismiss()
  }

  // MARK: Report a picture or video

  private var reportHeroURL: URL? { hasHero ? StoryDetail.safeURL(item.imageUrl) : nil }

  private var reportableMedia: [(MediaReportKind, URL)] {
    let picture: [(MediaReportKind, URL)] = reportHeroURL.map { [(MediaReportKind.image, $0)] } ?? []
    return picture + StoryDetail.videos(item).map { (MediaReportKind.video, $0.url) }
  }

  private var reportAction: (() -> Void)? {
    let media = reportableMedia
    guard !media.isEmpty else { return nil }
    return { report(media) }
  }

  private func reportButton(_ media: [(MediaReportKind, URL)]) -> some View {
    Button {
      report(media)
    } label: {
      Label(lang == .vi ? "Báo ảnh hoặc video lỗi" : "Report picture or video", systemImage: "exclamationmark.bubble")
    }
  }

  private func report(_ media: [(MediaReportKind, URL)]) {
    let id = item.id
    Task {
      var sent = true
      for (kind, url) in media {
        let ok = await MediaReporter.live.send(itemID: id, kind: kind, url: url)
        if !ok { sent = false }
      }
      let note: StoryReportNote = sent ? .sent : .failed
      withAnimation(Motion.quick) { reportNote = note }
      AccessibilityNotification.Announcement(note.text(lang)).post()
    }
  }

  /// The pager keeps neighbours alive, so only the page on screen puts its switch in the bar.
  @ToolbarContentBuilder private var languageToolbar: some ToolbarContent {
    if isCurrent {
      ToolbarItem(placement: .topBarTrailing) { languageSwitch }
        .aidrHiddenSharedBackground()
    }
  }

  private var languageSwitch: some View {
    StoryLanguageSwitch(item: item, shown: textLang) { column in
      track(.languageSwitch(to: column))
      withAnimation(Motion.quick) { chosen = column }
    }
  }

  private var creditText: String? {
    guard hasHero, !StoryDetail.heroSources(item).isEmpty, let host = StoryDetail.imageCredit(item) else { return nil }
    if let handle = xHandle(host) { return lang == .vi ? "Ảnh: @\(handle)" : "Image: @\(handle)" }
    return lang == .vi ? "Ảnh: \(host)" : "Image: \(host)"
  }

  /// Large text makes the credit taller than the fixed step the badge takes above it, so the two stack.
  private func stackedNotes(count: Int) -> some View {
    VStack(alignment: .trailing, spacing: Spacing.xs) {
      if heroPicture != nil || hasVideo, hasVideo || count > 1 {
        StoryMediaBadge(hasVideo: hasVideo, count: count)
          .padding(.trailing, framed ? Spacing.md : Spacing.lg)
          .padding(.bottom, creditText != nil ? 0 : framed ? Spacing.md : Spacing.xl)
          .allowsHitTesting(false)
      }
      imageCredit
    }
  }

  /// Small white text on the picture, bottom trailing, over a soft dark glow so it reads on any picture.
  @ViewBuilder private var imageCredit: some View {
    if let creditText {
      HStack(spacing: 4) {
        if !typeSize.isAccessibilitySize, let host = StoryDetail.imageCredit(item), xHandle(host) != nil, let mark = SourceMarks.mark(host: "x.com") {
          SourceMarkView(mark: mark, size: 12)
        }
        Text(creditText)
      }
        .font(.inter(11, .medium, relativeTo: .caption2))
        .foregroundStyle(.white)
        .shadow(color: .black.opacity(0.85), radius: 2)
        .shadow(color: .black.opacity(0.6), radius: 6)
        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
        .multilineTextAlignment(.trailing)
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, 2)
        .background { Ellipse().fill(.black.opacity(0.35)).blur(radius: 10) }
        .padding(.trailing, Spacing.sm)
        // Above the fade into the page, which is the page's own colour and would swallow white text.
        .padding(.bottom, framed ? Spacing.sm : Spacing.xxl + Spacing.xs)
        .allowsHitTesting(false)
        .accessibilityIdentifier("story-image-credit")
    }
  }

  /// `x.com/GoogleDeepMind` reads as the handle: the mark says which network.
  private func xHandle(_ credit: String) -> String? {
    let parts = credit.split(separator: "/")
    guard parts.count == 2, ["x.com", "twitter.com"].contains(String(parts[0])) else { return nil }
    return String(parts[1])
  }

  // MARK: Share card

  private var cardContent: ShareCardContent {
    let meta = StoryDetail.meta(item, lang: lang)
    return ShareCardContent(
      topic: meta.topic, topicColor: meta.topicColor,
      dateLine: StoryDetail.dateLine(item, lang: lang) ?? "",
      headline: headline?.text ?? item.title, tags: item.tags,
      summary: StoryDetail.summaryText(item, lang: textLang, length: prefsStore.prefs.summaryLength),
      image: heroPicture?.image)
  }
}

private struct StoryReadNext: View {
  let currentID: String
  let lang: Lang
  @Binding var ids: [String]

  @Environment(AppState.self) private var appState
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @State private var stories: [TodayStory] = []
  @State private var learned: [String] = []

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if !stories.isEmpty {
        Text(lang == .vi ? "Đọc tiếp" : "Read next")
          .font(.inter(13, .semibold, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .padding(.top, Spacing.xl)
          .padding(.bottom, Spacing.xs)
          .accessibilityAddTraits(.isHeader)
        ForEach(Array(stories.enumerated()), id: \.element.id) { index, story in
          StoryRow(
            story: story, learned: learned, lang: lang, identifier: "read-next-\(index + 1)",
            neighbors: appState.storyIDs.contains(story.id) ? appState.storyIDs : stories.map(\.id)
          )
          .padding(.horizontal, -Spacing.lg)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .environment(\.storyZoom, nil)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-read-next")
    .task(id: "\(currentID)|\(lang.rawValue)|\(prefsStore.prefs.bilingual)|\(prefsStore.prefs.summaryLength.rawValue)") { await load() }
  }

  private func load() async {
    let saved = await ContentClient.live.savedFeed()
    if Task.isCancelled { return }
    guard let feed = saved?.value else {
      stories = []
      ids = []
      return
    }
    let ordered = feed.days.flatMap {
      TodayStories.visible(
        $0.items, lang: lang, bilingual: prefsStore.prefs.bilingual,
        length: prefsStore.prefs.summaryLength)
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
    self.ids = picked.map(\.id)
    learned = feed.learnedKeywords
  }
}

private struct StoryPopGate: UIViewControllerRepresentable {
  var allowsEdgePop: Bool

  func makeUIViewController(context: Context) -> Gate {
    let gate = Gate()
    gate.view.isUserInteractionEnabled = false
    gate.view.backgroundColor = .clear
    return gate
  }

  func updateUIViewController(_ gate: Gate, context: Context) {
    gate.allowsEdgePop = allowsEdgePop
    gate.apply()
  }

  final class Gate: UIViewController {
    var allowsEdgePop = true

    override func didMove(toParent parent: UIViewController?) {
      super.didMove(toParent: parent)
      if parent != nil { apply() }
    }

    override func viewDidAppear(_ animated: Bool) {
      super.viewDidAppear(animated)
      apply()
    }

    override func viewDidDisappear(_ animated: Bool) {
      super.viewDidDisappear(animated)
      setPop(edge: true, content: true)
    }

    func apply() {
      setPop(edge: allowsEdgePop, content: false)
    }

    private func setPop(edge: Bool, content: Bool) {
      guard let nav = navigationController else { return }
      nav.interactivePopGestureRecognizer?.isEnabled = edge
      if #available(iOS 26, *) {
        nav.interactiveContentPopGestureRecognizer?.isEnabled = content
      }
    }
  }
}

private struct StoryTabBarScrollTarget: UIViewRepresentable {
  var isCurrent: Bool

  func makeUIView(context: Context) -> Marker {
    let marker = Marker()
    marker.isUserInteractionEnabled = false
    marker.isAccessibilityElement = false
    return marker
  }

  func updateUIView(_ marker: Marker, context: Context) {
    marker.isCurrent = isCurrent
  }

  static func dismantleUIView(_ marker: Marker, coordinator: ()) {
    marker.relinquish()
  }

  final class Marker: UIView {
    var isCurrent = false {
      didSet { if isCurrent != oldValue { schedule() } }
    }
    private weak var claimed: UIScrollView?
    private var owners: [Owner] = []

    private struct Owner {
      weak var controller: UIViewController?
    }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      schedule()
    }

    private func schedule() {
      Task { @MainActor [weak self] in self?.apply() }
    }

    private func apply() {
      if isCurrent, window != nil { claim() } else { relinquish() }
    }

    private func claim() {
      guard let scroll = enclosingScrollView() else { return }
      var controllers: [UIViewController] = []
      var candidate = owningController()
      while let controller = candidate, !(controller is UITabBarController) {
        controllers.append(controller)
        candidate = controller.parent
      }
      for controller in controllers where controller.contentScrollView(for: .bottom) !== scroll {
        controller.setContentScrollView(scroll, for: .bottom)
      }
      claimed = scroll
      owners = controllers.map { Owner(controller: $0) }
    }

    func relinquish() {
      let scroll = claimed
      for owner in owners {
        guard let controller = owner.controller, controller.contentScrollView(for: .bottom) === scroll else { continue }
        controller.setContentScrollView(nil, for: .bottom)
      }
      owners = []
      claimed = nil
    }

    private func enclosingScrollView() -> UIScrollView? {
      var view = superview
      while let current = view {
        if let scroll = current as? UIScrollView { return scroll }
        view = current.superview
      }
      return nil
    }

    private func owningController() -> UIViewController? {
      var responder = next
      while let current = responder {
        if let controller = current as? UIViewController { return controller }
        responder = current.next
      }
      return nil
    }
  }
}

enum StoryReportNote: Hashable {
  case sent
  case failed
  case less

  func text(_ lang: Lang) -> String {
    switch self {
    case .sent:
      lang == .vi ? "Cảm ơn bạn. AI;DR sẽ xem lại ảnh hoặc video này." : "Thanks. We'll check this picture or video."
    case .failed:
      lang == .vi ? "Chưa gửi được. Thử lại sau nhé." : "Couldn't send the report. Try again later."
    case .less:
      lang == .vi ? "Đã ghi nhận. Bạn sẽ thấy ít tin kiểu này hơn." : "Got it. You'll see less like this."
    }
  }
}

private struct StoryReportToast: View {
  let note: StoryReportNote
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    Group {
      if typeSize.isAccessibilitySize {
        // Many lines: the round ends of a capsule would cut into the text.
        message.aidrGlass(.regular, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
      } else {
        message.aidrGlass(.regular, in: Capsule())
      }
    }
    .padding(.horizontal, Spacing.xl)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("story-report-toast")
  }

  private var message: some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: note == .failed ? "exclamationmark.circle" : "checkmark.circle.fill")
      Text(note.text(lang))
        .fixedSize(horizontal: false, vertical: true)
    }
    .font(.inter(14, .medium, relativeTo: .footnote))
    .foregroundStyle(Palette.foreground)
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.md)
  }
}

extension View {
  @ViewBuilder
  fileprivate func aidrNoBottomEdge() -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(true, for: .bottom)
    } else {
      self
    }
  }
}
