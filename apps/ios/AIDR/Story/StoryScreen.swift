import AIDRKit
import SwiftUI
import UIKit

/// The story page, laid out like a magazine page: the picture whole over a
/// blurred copy of itself, a big tight headline, the AI;DR summary in a
/// readable measure, a share line, the sources, and tags.
///
/// The pages of the list that opened the story sit side by side in a paging
/// scroll view. The page on each side is built before the finger moves, from
/// the disk cache, so a swipe does not open onto a blank page. The page
/// scrolls vertically inside it and the system keeps each drag on its first axis.
struct StoryScreen: View {
  let id: String
  let lang: Lang

  @State private var shownID: String?
  /// The last page the pager actually settled on. `shownID` can clear for a
  /// frame while the scroll view retargets; the neighbors stay built around this.
  @State private var parked: String
  /// The list that opened this story, or the story alone. Read once: the
  /// app-wide list changes when another tab or screen opens a story.
  @State private var ids: [String]
  @State private var chrome = StoryChrome()
  /// The story a pull past the end opened, pushed like a Read next row.
  @State private var pulled: Route?
  @Environment(AppState.self) private var appState

  init(id: String, lang: Lang, list: [String] = []) {
    self.id = id
    self.lang = lang
    _shownID = State(initialValue: id)
    _parked = State(initialValue: id)
    _ids = State(initialValue: Self.pages(list, opening: id))
  }

  /// `list` once per id, in order, when it holds `id`; else `id` alone.
  /// Repeated ids would break the pager's identity and its scroll position.
  static func pages(_ list: [String], opening id: String) -> [String] {
    var seen = Set<String>()
    let unique = list.filter { seen.insert($0).inserted }
    return unique.contains(id) ? unique : [id]
  }

  /// The page on screen, and the one on each side.
  private var focus: String { shownID ?? parked }

  private var nearIDs: Set<String> {
    guard let index = ids.firstIndex(of: focus) else { return [focus] }
    let lower = ids.index(index, offsetBy: -1, limitedBy: ids.startIndex) ?? ids.startIndex
    let upper = ids.index(index, offsetBy: 1, limitedBy: ids.index(before: ids.endIndex)) ?? index
    return Set(ids[lower...upper])
  }

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView(.horizontal) {
        // Not lazy: the next page has to exist before the swipe, or the first
        // frames of it are the empty scroll background.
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
      // The page on screen is always the focused one, never the placeholder at
      // offset zero, also when the list arrives after the first layout.
      .onAppear { reveal(proxy) }
      .onChange(of: ids) { _, _ in reveal(proxy) }
    }
    .onChange(of: shownID) { _, next in
      if let next { parked = next }
    }
    // A screen that opened on its story alone takes the list set right after
    // the push, while the reader is still on the first page.
    .onChange(of: appState.storyIDs) { _, list in adopt(list) }
    // A right swipe turns the page. iOS 26 also treats a drag anywhere on the
    // page as back, which was sending a pull and a previous-story swipe home.
    .background(StoryPopGate(allowsEdgePop: ids.first == focus))
    // Every page runs up under the bars; one with no picture leaves their room itself.
    .ignoresSafeArea(.container, edges: .top)
    .background(Palette.background)
    .navigationBarTitleDisplayMode(.inline)
    .toolbarBackgroundVisibility(chrome.heroUnderBar ? .hidden : .automatic, for: .navigationBar)
    // The page color behind the clock and the back button, so the words never
    // run under them once the picture has scrolled away.
    .overlay(alignment: .top) {
      // From the top edge of the screen: laid out in the safe area, the
      // backdrop started under the clock and left it bare.
      ZStack(alignment: .top) {
        if !chrome.heroUnderBar { StoryBarBackdrop().transition(.opacity) }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .ignoresSafeArea(.container, edges: .top)
      .allowsHitTesting(false)
      .animation(Motion.quick, value: chrome.heroUnderBar)
    }
    // One destination for the screen, not one per page of the pager.
    .navigationDestination(item: $pulled) { RouteDestination(route: $0, lang: lang) }
    // No bottom bar of its own: the actions sit inline under the tags. The tab
    // bar stays; RootView lets it tuck into its minimized form as the page
    // scrolls, and StoryTabBarScrollTarget points it at the page on screen.
    .accessibilityAction(named: Text(lang == .vi ? "Tin sau" : "Next story")) { turn(1) }
    .accessibilityAction(named: Text(lang == .vi ? "Tin trước" : "Previous story")) { turn(-1) }
  }

  /// What a tap on a Read next row does: hand over its list, then push.
  private func openNext(_ next: String, neighbors: [String]) {
    appState.storyIDs = neighbors
    var transaction = Transaction()
    transaction.disablesAnimations = !Motion.enabled
    withTransaction(transaction) { pulled = .story(id: next) }
  }

  private func adopt(_ list: [String]) {
    guard ids == [id], focus == id else { return }
    let next = Self.pages(list, opening: id)
    if next != ids { ids = next }
  }

  private func reveal(_ proxy: ScrollViewProxy) {
    let target = focus
    scroll(proxy, to: target)
    // Once more after this layout pass, for a list that changed in it.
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

/// Where the story picture stands against the status and navigation bars.
enum StoryHeroBar {
  /// The bottom of the status and navigation bars on a Dynamic Island phone.
  static let barBottom: CGFloat = 116
  /// How far down the page color behind the bars reaches.
  static let backdropHeight = barBottom + 12

  /// True while the picture still fills the space under the bars. A picture
  /// not measured yet counts as covering, so the bar does not flash on open.
  static func covers(scrolled: CGFloat, heroHeight: CGFloat) -> Bool {
    heroHeight <= 0 || scrolled < heroHeight - barBottom
  }
}

/// The page color behind the status and navigation bars, fading out below
/// them.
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

/// What the shown page tells the screen around it.
@MainActor
@Observable
final class StoryChrome {
  /// The shown page has a picture under the navigation bar.
  var heroUnderBar = false
}

/// One story in the pager, with its own store: painted from the disk cache
/// (or the feed's copy) at once, then refreshed.
private struct StoryPage: View {
  let id: String
  let lang: Lang
  let isCurrent: Bool
  let chrome: StoryChrome
  let openNext: @MainActor (String, [String]) -> Void

  @State private var store: StoryStore
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.storySurface) private var surface

  init(
    id: String, lang: Lang, isCurrent: Bool, chrome: StoryChrome,
    openNext: @escaping @MainActor (String, [String]) -> Void
  ) {
    self.openNext = openNext
    self.id = id
    self.lang = lang
    self.isCurrent = isCurrent
    self.chrome = chrome
    _store = State(initialValue: StoryStore(id: id))
  }

  var body: some View {
    content
      .task { await store.load() }
      // Only the page on screen counts as read, not the neighbors built beside it.
      .onChange(of: isCurrent, initial: true) { _, current in
        if current {
          ReadingMarks.shared.markRead(id)
          track(.storyOpen(surface))
        }
      }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active, isCurrent { Task { await store.refresh() } }
      }
      // The pages beside the shown one are drawn but not read out.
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
  @Environment(\.dismiss) private var dismiss
  /// "Why this story?" is up.
  @State private var showingWhy = false
  /// The ids of the Read next rows, in order.
  @State private var readNext: [String] = []
  @State private var hero: HeroState
  /// The picture or poster the hero shows, so the viewer opens on it.
  @State private var heroURL: URL?
  @State private var heroHeight: CGFloat = 0
  /// The picture still fills the space under the navigation bar.
  @State private var heroCoversBar = true
  @State private var scroll = StoryScroll()
  @State private var web: StoryLink?
  @State private var composing = false
  @State private var showingSources = false
  @State private var contributing = false
  @State private var showingMedia = false
  /// The note shown after a picture or video report, then cleared.
  @State private var reportNote: StoryReportNote?
  @Namespace private var pictureZoom
  /// The column the reader picked for this story. Nil until they pick.
  @State private var chosen: Lang?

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
    // Paint the first frame from whatever size the rows already decoded, so the zoom lands on a picture.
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

  /// The column on screen. Either reader can pick the other one. An English
  /// reader starts on English. A Vietnamese reader starts on Vietnamese, or
  /// English when the story has no Vietnamese.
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

  private var heroUnderBar: Bool { hasHero && heroCoversBar }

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
      // The tab bar follows this page's scroll, not the sideways pager's.
      .background(StoryTabBarScrollTarget(isCurrent: isCurrent))
    }
    // The picture runs up under the status bar and the navigation bar, so a
    // story opens full bleed. With no picture `heroBlock` holds their room.
    .ignoresSafeArea(.container, edges: .top)
    // A pull past the top has to move, or the hero cannot grow.
    .scrollBounceBehavior(.always, axes: .vertical)
    // The bar sits clear on the picture, then takes its usual edge once the
    // text scrolls up under the clock.
    .aidrHeroUnderBar(heroUnderBar)
    // No bottom edge effect under the tab bar, as on the list tabs: a hard one
    // drew a blank band and a soft one washed out the last lines.
    .aidrNoBottomEdge()
    .onScrollGeometryChange(
      for: Bool.self,
      of: { [heroHeight] geometry in
        StoryHeroBar.covers(scrolled: geometry.contentOffset.y + geometry.contentInsets.top, heroHeight: heroHeight)
      }
    ) { _, covers in
      heroCoversBar = covers
    }
    // Keyed on both: a page with no picture that becomes the current one
    // must clear the flag the page before it left set, or the bar stays clear
    // and its backdrop off while the words scroll up under the clock.
    .onChange(of: [isCurrent, heroUnderBar], initial: true) { _, _ in
      if isCurrent { chrome.heroUnderBar = heroUnderBar }
    }
    // Only a pull past an edge is tracked, so scrolling inside the story costs
    // nothing. At the top the hero grows to show the whole picture (a story
    // refreshes when it opens and when the app comes back, so that pull is the
    // picture's). At the end the pull opens the next story.
    .onScrollGeometryChange(
      for: CGFloat.self,
      of: { geometry in
        StoryPull.overscroll(
          offsetY: geometry.contentOffset.y, contentHeight: geometry.contentSize.height,
          containerHeight: geometry.containerSize.height, topInset: geometry.contentInsets.top,
          bottomInset: geometry.contentInsets.bottom)
      }
    ) { _, past in
      scroll.offset = min(0, past)
      scroll.endPull = max(0, past)
    }
    // How far down the reader is, in twentieths, for the Continue row on
    // Today. It changes once per 5% of the story, not on every frame.
    .onScrollGeometryChange(
      for: Int.self,
      of: { geometry in
        ContinueReading.step(
          offsetY: geometry.contentOffset.y + geometry.contentInsets.top, contentHeight: geometry.contentSize.height,
          containerHeight: geometry.containerSize.height)
      }
    ) { _, step in
      if isCurrent { ContinueMarks.shared.record(item.id, step: step) }
    }
    // Decided as the finger lifts. The bounce of a fling never counts.
    .onScrollPhaseChange { old, new in
      scroll.dragging = new == .interacting
      if old == .interacting, new != .interacting, isCurrent, StoryPull.opens(scroll.endPull) {
        openReadNext()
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
    // The neighbors load their picture without Low Data access; the page
    // that becomes the current one loads again with it.
    .task(id: heroLoadKey) { await loadHero() }
    .fullScreenCover(item: $web) { link in
      StorySafariView(url: link.url).ignoresSafeArea()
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
      StorySourcesSheet(main: groups.main, more: groups.more, lang: lang)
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

  private func openReadNext() {
    guard let next = readNext.first else { return }
    openNext(next, appState.storyIDs.contains(next) ? appState.storyIDs : readNext)
  }

  // MARK: Hero

  @ViewBuilder private var heroBlock: some View {
    if case .absent = hero {
      // Nothing to show: the words start below the bars and their backdrop.
      Color.clear.frame(height: StoryHeroBar.backdropHeight)
    } else {
      let media = StoryDetail.media(item)
      let count = media.count
      StoryHero(
        state: hero, glyph: TopicGlyph.symbol(forCategory: item.category), scroll: scroll,
        hasVideo: hasVideo, count: count,
        countLabel: lang == .vi ? "\(count) ảnh và video" : "\(count) items",
        openLabel: openLabel(media),
        open: openMedia, transition: pictureZoom)
      .onGeometryChange(for: CGFloat.self, of: { proxy in proxy.size.height }, action: { height in heroHeight = height })
      .contextMenu {
        if !reportableMedia.isEmpty { reportButton(reportableMedia) }
      }
    }
  }

  /// "Play video" when the hero opens on a video; else what the viewer holds.
  private func openLabel(_ media: [StoryMedia]) -> String {
    let start = StoryDetail.startPage(media, hero: heroURL)
    if media.indices.contains(start), media[start].isVideo { return lang == .vi ? "Phát video" : "Play video" }
    if hasVideo { return lang == .vi ? "Xem ảnh và video" : "Open pictures and videos" }
    return lang == .vi ? "Xem ảnh" : "Open picture"
  }

  /// The first of the story's picture and video posters that loads and is not blank.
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
    // A picture already on screen stays. A video keeps the placeholder as its way in.
    if case .ready = hero { return }
    withAnimation(Motion.spring) { hero = hasVideo ? .loading : .absent }
  }

  // MARK: Text

  /// The reading column, after the picture: the credit and language line, the
  /// meta line, headline, summary, tags, the actions and Read next.
  private var column: some View {
    VStack(alignment: .leading, spacing: 0) {
      slimLine.padding(.bottom, Spacing.md)
      StoryHeader(
        item: item, isComplete: isComplete, fetchedAt: fetchedAt, isOffline: isOffline, lang: lang, textLang: textLang)
      StorySummary(item: item, isComplete: isComplete, lang: textLang)
      if !item.tags.isEmpty { StoryTags(tags: item.tags).padding(.bottom, Spacing.md) }
      actions
      StoryReadNext(currentID: item.id, lang: lang, ids: $readNext)
    }
    .padding(.horizontal, Spacing.xl - 4)
    .padding(.top, Spacing.sm)
    .padding(.bottom, Spacing.xxl)
    .frame(maxWidth: 680, alignment: .leading)
    .frame(maxWidth: .infinity)
  }

  /// One slim line under the picture: the compact language switch, then the
  /// picture's credit to its right.
  private var slimLine: some View {
    HStack(spacing: Spacing.md) {
      languageSwitch.fixedSize()
      imageCredit
      Spacer(minLength: 0)
    }
  }

  private var actions: some View {
    StoryActions(
      item: item, lang: lang, textLang: textLang, headline: headline?.text ?? item.title,
      sourceCount: StoryDetail.sourceCount(item),
      readSource: {
        track(.readOriginal)
        LearnedTaste.shared.record(.open, item)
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
      reportMedia: reportAction
    )
  }

  // MARK: Taste

  /// Where the story sits for this reader. The lists that open a story do not
  /// hand over their place, so the top of the day and the explore slot are never named here.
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

  /// The hero picture's URL while the page shows one.
  private var reportHeroURL: URL? { hasHero ? StoryDetail.safeURL(item.imageUrl) : nil }

  /// What the more menu's report covers: the picture on the page and its videos.
  private var reportableMedia: [(MediaReportKind, URL)] {
    let picture: [(MediaReportKind, URL)] = reportHeroURL.map { [(MediaReportKind.image, $0)] } ?? []
    return picture + StoryDetail.videos(item).map { (MediaReportKind.video, $0.url) }
  }

  /// The more menu's report action; nil hides it on a story with no picture or video.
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

  /// Sends one report per media and says whether they went through.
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

  private var languageSwitch: some View {
    StoryLanguageSwitch(item: item, shown: textLang) { column in
      track(.languageSwitch(to: column))
      withAnimation(Motion.quick) { chosen = column }
    }
  }

  @ViewBuilder private var imageCredit: some View {
    if hasHero, !StoryDetail.heroSources(item).isEmpty, let host = StoryDetail.publisherHost(StoryDetail.safeURL(item.url)) {
      Text(lang == .vi ? "Ảnh: \(host)" : "Image: \(host)")
        .font(.inter(12, relativeTo: .caption))
        .foregroundStyle(Palette.mutedForeground)
        .lineLimit(1)
        .accessibilityIdentifier("story-image-credit")
    }
  }

  // MARK: Share card

  private var cardContent: ShareCardContent {
    let meta = StoryDetail.meta(item, lang: lang)
    return ShareCardContent(
      topic: meta.topic, topicColor: meta.topicColor,
      dateLine: StoryDetail.dateLine(item, lang: lang) ?? "",
      headline: headline?.text ?? item.title, tags: item.tags,
      summary: StoryDetail.summaryText(item, lang: textLang), image: heroPicture?.image)
  }
}

/// The next stories in the list that opened this one, from the cached feed,
/// as flat rows with a thumbnail when the story has one. Read once per story,
/// not on every redraw.
private struct StoryReadNext: View {
  let currentID: String
  let lang: Lang
  /// The rows' ids, for the pull past the end.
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
          // The rows bring their own gutter; the column already has one.
          .padding(.horizontal, -Spacing.lg)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    // The rows push their story with a plain push, not the zoom of the list that opened this one.
    .environment(\.storyZoom, nil)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("story-read-next")
    // Rows here use the opener of the tab stack that shows the story, so a long
    // press can offer Open. Each opener is a plain push.
    .task(id: "\(currentID)|\(lang.rawValue)|\(prefsStore.prefs.bilingual)") { await load() }
  }

  /// The feed is read off the main thread when this process has not decoded it yet.
  private func load() async {
    let saved = await ContentClient.live.savedFeed()
    if Task.isCancelled { return }
    guard let feed = saved?.value else {
      stories = []
      ids = []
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
    self.ids = picked.map(\.id)
    learned = feed.learnedKeywords
  }
}

/// The pager owns sideways drags. iOS 26 pops when a drag starts anywhere on
/// the page (`interactiveContentPopGestureRecognizer`); that was taking the
/// previous-story swipe and a pull at the top. The edge swipe still goes back,
/// and only from the first story, where there is no previous page.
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

/// The scroll view the tab bar watches (iOS 26 minimizes it as that view
/// scrolls down). Left to itself UIKit takes the first one it finds under the
/// screen, which is the sideways pager: it never scrolls down, so the bar
/// stayed full over a story. The page on screen hands its own vertical scroll
/// view to every controller between it and the tab bar controller, and takes
/// it back when another page or screen takes over, so a list tab under it
/// goes back to UIKit's own pick.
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

    /// After this pass: on the first one the controllers around the page are
    /// not in place yet.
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

    /// Gives the edge back, only where this page still holds it: the page or
    /// story that took over may have claimed it first.
    func relinquish() {
      let scroll = claimed
      for owner in owners {
        guard let controller = owner.controller, controller.contentScrollView(for: .bottom) === scroll else { continue }
        controller.setContentScrollView(nil, for: .bottom)
      }
      owners = []
      claimed = nil
    }

    /// The page's vertical scroll view: the nearest one above this view. The
    /// pager is further up.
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

/// What a picture or video report came to.
enum StoryReportNote: Hashable {
  case sent
  case failed
  /// "Show less like this" took.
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

/// The short confirmation after a report, floating over the bottom of the page.
private struct StoryReportToast: View {
  let note: StoryReportNote
  let lang: Lang

  var body: some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: note == .failed ? "exclamationmark.circle" : "checkmark.circle.fill")
      Text(note.text(lang))
        .fixedSize(horizontal: false, vertical: true)
    }
    .font(.inter(14, .medium, relativeTo: .footnote))
    .foregroundStyle(Palette.foreground)
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.md)
    .aidrGlass(.regular, in: Capsule())
    .padding(.horizontal, Spacing.xl)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("story-report-toast")
  }
}

extension View {
  /// No bottom edge effect, over the hard one the tabs above set.
  @ViewBuilder
  fileprivate func aidrNoBottomEdge() -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(true, for: .bottom)
    } else {
      self
    }
  }
}
