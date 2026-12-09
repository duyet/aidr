import AIDRKit
import SwiftUI
import UIKit

/// Full-screen vertical paging over the endless list: today's cover, video and
/// stories, its end page, then older days, each opened by a day page.
///
/// One signal drives everything that should happen after a swipe: the page the
/// reader has settled on (`settled`, set when scrolling comes to rest). The
/// haptic, the video, finishing the brief and loading the next day all follow
/// it, so a half-finished swipe starts nothing.
///
/// The scroll view runs under the status bar and the tab bar, so each page
/// pads itself with BriefInsets.
struct BriefPager: View {
  let flow: BriefFlow
  let lang: Lang
  /// Highlight keywords for every story page.
  let learned: [String]
  /// Feed is the selected tab and no story is pushed over it.
  let isFront: Bool
  let offline: Bool
  let updatedAt: Date?
  let readDays: BriefReadDays
  /// Stories of each day already read, hidden or not, by edition date.
  let readCounts: [String: Int]
  /// Story places counted over the stories left, by page id (BriefReadView).
  let numbers: [String: BriefStoryNumber]
  let onFinished: () -> Void
  /// The reader settled on a page of this day.
  let onArrive: (String) -> Void
  let onRetry: () -> Void

  @State private var page: String?
  /// The page scrolling last came to rest on.
  @State private var settled: String?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  init(
    flow: BriefFlow, lang: Lang, learned: [String], isFront: Bool, offline: Bool, updatedAt: Date?,
    readDays: BriefReadDays, readCounts: [String: Int], numbers: [String: BriefStoryNumber],
    onFinished: @escaping () -> Void,
    onArrive: @escaping (String) -> Void, onRetry: @escaping () -> Void
  ) {
    self.flow = flow
    self.lang = lang
    self.learned = learned
    self.isFront = isFront
    self.offline = offline
    self.updatedAt = updatedAt
    self.readDays = readDays
    self.readCounts = readCounts
    self.numbers = numbers
    self.onFinished = onFinished
    self.onArrive = onArrive
    self.onRetry = onRetry
    // A saved page only counts while it is still in the list.
    let saved = BriefResume.pageId.flatMap { id in flow.pages.contains { $0.id == id } ? id : nil }
    _page = State(initialValue: saved)
  }

  private var pages: [BriefPage] { flow.pages }
  private var currentId: String { page ?? pages.first?.id ?? "" }
  private var current: BriefPage? { pages.first { $0.id == currentId } }

  /// A video page and a full-bleed photo page sit on dark artwork; every other
  /// page follows the reader's appearance.
  private var onArtwork: Bool { Self.isArtwork(current) }

  /// The same for the page the reader settled on. The color scheme and the
  /// tab bar follow this one, so a swipe in progress does not flip them at
  /// every page it passes.
  private var settledOnArtwork: Bool {
    let id = settled ?? currentId
    return Self.isArtwork(pages.first { $0.id == id })
  }

  private static func isArtwork(_ page: BriefPage?) -> Bool {
    switch page {
    case .video: true
    case .story(let story): BriefPictureKinds.kind(for: story) == .photo
    default: false
    }
  }

  var body: some View {
    let insets = BriefInsets.pages
    let list = pages
    let ids = storyIDs
    ZStack(alignment: .top) {
      Palette.background.ignoresSafeArea()
      ScrollView(.vertical) {
        LazyVStack(spacing: 0) {
          ForEach(list) { item in
            pageView(item, insets: insets, storyIDs: ids)
              .containerRelativeFrame([.horizontal, .vertical])
          }
        }
        .scrollTargetLayout()
      }
      .scrollTargetBehavior(.paging)
      .scrollPosition(id: $page)
      .scrollIndicators(.hidden)
      .ignoresSafeArea()
      .onScrollPhaseChange { _, phase in
        if phase == .idle { settle() }
      }
      // The chrome sits in the safe area, so it needs no inset math.
      if let progress = flow.progress(of: currentId), !appState.briefChromeHidden {
        BriefProgressBar(
          fraction: Double(progress.position) / Double(max(progress.total, 1)), onArtwork: onArtwork,
          label: lang == .vi ? "Tiến độ" : "Progress", value: "\(progress.position)/\(progress.total)",
          pageId: currentId
        )
        .padding(.top, 4)
      }
    }
    .sensoryFeedback(.impact(flexibility: .soft, intensity: 0.6), trigger: settled) { old, new in
      old != nil && new != nil
    }
    .onAppear { settle() }
    .onChange(of: settled) { _, id in
      guard let id else { return }
      BriefResume.pageId = id
      if id == "end" { onFinished() }
      if let date = flow.date(of: id) { onArrive(date) }
      prefetchImages(after: id)
    }
    .onChange(of: list.map(\.id)) { old, new in
      keepPlace(old: old, new: new)
      followNewDay(old: old, new: new)
    }
    // A story page the reader stays on for 2 seconds counts as read. It
    // stays in view until the Feed is left and opened again. Leaving the app,
    // the tab or the page changes the task id, which cancels the wait.
    .task(id: dwellPage) {
      guard let id = dwellPage, case .story(let story)? = pages.first(where: { $0.id == id }),
        let itemId = story.row.itemId
      else { return }
      try? await Task.sleep(for: .seconds(2))
      guard !Task.isCancelled, settled == id else { return }
      ReadingMarks.shared.markRead(itemId)
    }
    .preferredColorScheme(settledOnArtwork ? .dark : nil)
    .onChange(of: settledOnArtwork, initial: true) { _, on in appState.onDarkArtwork = on }
    .onDisappear {
      appState.onDarkArtwork = false
      appState.briefChromeHidden = false
    }
  }

  /// The settled page while the reader is looking at it; nil in another tab,
  /// under a pushed story or out of the app.
  private var dwellPage: String? { isFront && scenePhase == .active ? settled : nil }

  private func settle() {
    let id = currentId
    if settled != id { settled = id }
  }

  /// A tap on a preview thumbnail: scroll to that story's page. Without an
  /// animation the scroll view reports no phase change, so settle here.
  private func open(_ id: String) {
    guard pages.contains(where: { $0.id == id }) else { return }
    withAnimation(reduceMotion ? nil : .smooth) { page = id }
    if reduceMotion { settle() }
  }

  /// The page on screen left the list (it was read, or the switch hid it):
  /// go on to the page that followed it, at once.
  private func keepPlace(old: [String], new: [String]) {
    guard let current = page, !new.contains(current), let index = old.firstIndex(of: current) else { return }
    let next = old[(index + 1)...].first(where: { new.contains($0) }) ?? new.last
    var transaction = Transaction()
    transaction.disablesAnimations = true
    withTransaction(transaction) { page = next }
    settle()
  }

  /// A day that finished loading while the reader waited on the closing page
  /// goes into view, instead of landing above them.
  private func followNewDay(old: [String], new: [String]) {
    guard settled == "tail", let first = new.first(where: { !old.contains($0) && $0 != "tail" }) else { return }
    withAnimation(reduceMotion ? nil : .smooth) { page = first }
  }

  /// Every story of the loaded days, in reading order. A story that runs on
  /// two days is listed once: the story pager needs unique ids.
  private var storyIDs: [String] {
    var seen = Set<String>()
    return pages.compactMap { page -> String? in
      guard case .story(let story) = page, let id = story.row.itemId, seen.insert(id).inserted else { return nil }
      return id
    }
  }

  /// Warms the images of the next two story pages.
  private func prefetchImages(after id: String) {
    let ids = pages.map(\.id)
    guard let index = ids.firstIndex(of: id) else { return }
    for case .story(let story) in pages[(index + 1)...].prefix(2) {
      if let url = story.imageURL {
        ImagePipeline.shared.prefetch(url, maxPixel: ImagePipeline.card)
        if let small = story.backdropURL(base: ThumbSource.base) {
          ImagePipeline.shared.prefetch(small, maxPixel: ImagePipeline.backdrop)
        }
      }
    }
  }

  @ViewBuilder private func pageView(_ item: BriefPage, insets: EdgeInsets, storyIDs: [String]) -> some View {
    switch item {
    case .cover(let cover):
      BriefCoverPage(
        cover: cover, lang: lang, offline: offline, updatedAt: updatedAt, readCount: readCounts[cover.date] ?? 0,
        insets: insets, onOpen: open)
    case .video(let video):
      BriefVideoPage(
        video: video, lang: lang, insets: insets,
        active: settled == item.id && currentId == item.id && scenePhase == .active)
    case .story(let story):
      BriefStoryPage(
        story: story,
        number: numbers[story.pageId] ?? BriefStoryNumber(position: story.position, total: story.total),
        learned: learned, lang: lang, insets: insets, neighbors: storyIDs)
    case .end:
      BriefEndPage(
        date: flow.segments.first?.date, lang: lang, readDays: readDays, offline: offline,
        updatedAt: updatedAt, hasEarlier: flow.segments.count > 1 || flow.tail != nil,
        readCount: flow.segments.first.flatMap { readCounts[$0.date] } ?? 0, insets: insets,
        onRestart: {
          withAnimation(reduceMotion ? nil : .smooth) { page = pages.first?.id }
        })
    case .day(let header):
      BriefDayPage(
        header: header, lang: lang, readCount: readCounts[header.date] ?? 0, insets: insets, onOpen: open)
    case .tail(let state):
      BriefTailPage(state: state, lang: lang, insets: insets, onRetry: onRetry)
    }
  }
}

/// A thin bar: the share of the day the reader has reached.
struct BriefProgressBar: View {
  let fraction: Double
  let onArtwork: Bool
  let label: String
  let value: String
  let pageId: String
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    GeometryReader { geo in
      ZStack(alignment: .leading) {
        Capsule().fill((onArtwork ? Color.white : Palette.foreground).opacity(0.22))
        Capsule().fill(Palette.signal).frame(width: geo.size.width * min(max(fraction, 0), 1))
      }
    }
    .frame(height: 3)
    .padding(.horizontal, Spacing.lg)
    .animation(reduceMotion ? nil : .smooth(duration: 0.3), value: fraction)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
    .accessibilityValue(value)
    .accessibilityIdentifier("brief-progress-\(pageId)")
  }
}

/// The page the reader was on. A preference change can rebuild the tab tree,
/// and the brief should come back to the same page, if it is still there.
@MainActor
enum BriefResume {
  static var pageId: String?
}

/// How far a full-bleed page keeps its content from the screen edges. Read from
/// the window, not from layout: the tab bar shrinks while the brief scrolls,
/// and the page layout must not move with it.
@MainActor
enum BriefInsets {
  /// The floating tab bar and the gap above it.
  static let tabBar: CGFloat = 70

  static var pages: EdgeInsets {
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first { $0.isKeyWindow }?.safeAreaInsets
    return EdgeInsets(
      top: window?.top ?? 59, leading: 0, bottom: (window?.bottom ?? 34) + tabBar, trailing: 0)
  }
}
