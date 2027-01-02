import AIDRKit
import SwiftUI
import UIKit

/// The page under the reader's finger and the one the pager last stopped on.
/// The pager's body must not read either: they change in the middle of a swipe, and every page on screen would be
/// made again. The small views that show them read them instead.
@MainActor
@Observable
final class BriefPlace {
  var page: String?
  var settled: String?

  init(page: String?) { self.page = page }

  func current(in flow: BriefFlow) -> String { page ?? flow.ids.first ?? "" }

  func settle(in flow: BriefFlow) {
    let id = current(in: flow)
    if settled != id { settled = id }
  }
}

struct BriefPager: View {
  let flow: BriefFlow
  let lang: Lang
  let learned: [String]
  let isFront: Bool
  let offline: Bool
  let updatedAt: Date?
  let readDays: BriefReadDays
  let readCounts: [String: Int]
  let numbers: [String: BriefStoryNumber]
  let onFinished: () -> Void
  let onArrive: (String) -> Void
  let onRetry: () -> Void

  @State private var place: BriefPlace
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.horizontalSizeClass) private var widthClass
  @Environment(\.dynamicTypeSize) private var typeSize
  @AppStorage(SettingsKey.feedStyle) private var feedStyleRaw = FeedStyle.automatic.rawValue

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
    let saved = BriefResume.pageId.flatMap { id in flow.contains(id) ? id : nil }
    _place = State(initialValue: BriefPlace(page: saved))
  }

  private var pages: [BriefPage] { flow.pages }

  var body: some View {
    Group {
      if widthClass == .regular {
        GeometryReader { geo in
          pager(
            insets: BriefInsets.pages(regularWidth: true, container: geo.safeAreaInsets), columns: columns(in: geo.size))
        }
      } else {
        pager(insets: BriefInsets.pages, columns: nil)
      }
    }
  }

  /// The same choice as Today: Automatic, List or Grid.
  private func columns(in pane: CGSize) -> Int? {
    FeedLayout.pageColumns(
      style: FeedStyle(rawValue: feedStyleRaw) ?? .automatic, regularWidth: widthClass == .regular,
      pad: DeviceName.isPad, pane: pane, accessibility: typeSize.isAccessibilitySize)
  }

  private func pager(insets: EdgeInsets, columns: Int?) -> some View {
    let list = pages
    let ids = flow.storyIds
    return ZStack(alignment: .top) {
      Palette.background.ignoresSafeArea()
      ScrollView(.vertical) {
        LazyVStack(spacing: 0) {
          ForEach(list) { item in
            pageView(item, insets: insets, columns: columns, storyIDs: ids)
              .containerRelativeFrame([.horizontal, .vertical])
          }
        }
        .scrollTargetLayout()
      }
      .scrollTargetBehavior(.paging)
      .modifier(BriefScrollPlace(place: place))
      .scrollIndicators(.hidden)
      .ignoresSafeArea()
      .onScrollPhaseChange { _, phase in
        if phase == .idle { place.settle(in: flow) }
      }
      BriefPagerProgress(flow: flow, place: place, lang: lang)
    }
    .modifier(
      BriefPagerStops(
        flow: flow, place: place, isFront: isFront,
        onStop: { id in
          if id == "end" { onFinished() }
          if let date = flow.date(of: id) { onArrive(date) }
          prefetchImages(after: id)
        })
    )
    .onAppear { place.settle(in: flow) }
    .onChange(of: flow.ids) { old, new in
      keepPlace(old: old, new: new)
      followNewDay(old: old, new: new)
    }
  }

  private func open(_ id: String) {
    guard flow.contains(id) else { return }
    withAnimation(reduceMotion ? nil : .smooth) { place.page = id }
    if reduceMotion { place.settle(in: flow) }
  }

  private func keepPlace(old: [String], new: [String]) {
    guard let current = place.page, !new.contains(current), let index = old.firstIndex(of: current) else { return }
    let next = old[(index + 1)...].first(where: { new.contains($0) }) ?? new.last
    var transaction = Transaction()
    transaction.disablesAnimations = true
    withTransaction(transaction) { place.page = next }
    place.settle(in: flow)
  }

  private func followNewDay(old: [String], new: [String]) {
    guard place.settled == "tail", let first = new.first(where: { !old.contains($0) && $0 != "tail" }) else { return }
    withAnimation(reduceMotion ? nil : .smooth) { place.page = first }
  }

  private func prefetchImages(after id: String) {
    guard let index = flow.index(of: id) else { return }
    for case .story(let story) in pages[(index + 1)...].prefix(2) {
      if let url = story.imageURL {
        ImagePipeline.shared.prefetch(url, maxPixel: ImagePipeline.card)
        if let small = story.backdropURL(base: ThumbSource.base) {
          ImagePipeline.shared.prefetch(small, maxPixel: ImagePipeline.backdrop)
        }
      }
    }
  }

  @ViewBuilder private func pageView(
    _ item: BriefPage, insets: EdgeInsets, columns: Int?, storyIDs: [String]
  ) -> some View {
    switch item {
    case .cover(let cover):
      BriefCoverPage(
        cover: cover, lang: lang, offline: offline, updatedAt: updatedAt, readCount: readCounts[cover.date] ?? 0,
        insets: insets, columns: columns, onOpen: open)
    case .video(let video):
      BriefPagerVideo(video: video, id: item.id, flow: flow, place: place, lang: lang, insets: insets)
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
          withAnimation(reduceMotion ? nil : .smooth) { place.page = pages.first?.id }
        })
    case .day(let header):
      BriefDayPage(
        header: header, lang: lang, readCount: readCounts[header.date] ?? 0, insets: insets, columns: columns,
        onOpen: open)
    case .tail(let state):
      BriefTailPage(state: state, lang: lang, insets: insets, onRetry: onRetry)
    }
  }
}

/// Ties the scroll view to `place`. A modifier's body can run again without touching the pages in `content`.
private struct BriefScrollPlace: ViewModifier {
  let place: BriefPlace

  func body(content: Content) -> some View {
    @Bindable var place = place
    content.scrollPosition(id: $place.page)
  }
}

/// What happens when the pager stops on a page.
private struct BriefPagerStops: ViewModifier {
  let flow: BriefFlow
  let place: BriefPlace
  let isFront: Bool
  let onStop: (String) -> Void

  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  func body(content: Content) -> some View {
    content
      .sensoryFeedback(.impact(flexibility: .soft, intensity: 0.6), trigger: place.settled) { old, new in
        old != nil && new != nil
      }
      .onChange(of: place.settled) { _, id in
        guard let id else { return }
        BriefResume.pageId = id
        onStop(id)
      }
      .task(id: dwellPage) {
        guard let id = dwellPage, case .story(let story)? = flow.page(withId: id),
          let itemId = story.row.itemId
        else { return }
        try? await Task.sleep(for: .seconds(2))
        guard !Task.isCancelled, place.settled == id else { return }
        ReadingMarks.shared.markRead(itemId)
      }
      .preferredColorScheme(settledOnArtwork ? .dark : nil)
      .onChange(of: settledOnArtwork, initial: true) { _, on in appState.onDarkArtwork = on }
      .onDisappear {
        appState.onDarkArtwork = false
        appState.briefChromeHidden = false
      }
  }

  private var dwellPage: String? { isFront && scenePhase == .active ? place.settled : nil }

  private var settledOnArtwork: Bool {
    BriefPictureKinds.isArtwork(flow.page(withId: place.settled ?? place.current(in: flow)))
  }
}

private struct BriefPagerProgress: View {
  let flow: BriefFlow
  let place: BriefPlace
  let lang: Lang
  @Environment(AppState.self) private var appState

  var body: some View {
    let id = place.current(in: flow)
    if let progress = flow.progress(of: id), !appState.briefChromeHidden {
      BriefProgressBar(
        fraction: Double(progress.position) / Double(max(progress.total, 1)),
        onArtwork: BriefPictureKinds.isArtwork(flow.page(withId: id)),
        label: lang == .vi ? "Tiến độ" : "Progress", value: "\(progress.position)/\(progress.total)", pageId: id
      )
      .padding(.top, 4)
    }
  }
}

/// The video plays only on the page the pager stopped on.
private struct BriefPagerVideo: View {
  let video: BriefVideo
  let id: String
  let flow: BriefFlow
  let place: BriefPlace
  let lang: Lang
  let insets: EdgeInsets
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    BriefVideoPage(
      video: video, lang: lang, insets: insets,
      active: place.settled == id && place.current(in: flow) == id && scenePhase == .active)
  }
}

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

@MainActor
enum BriefResume {
  static var pageId: String?
}

@MainActor
enum BriefInsets {
  static let tabBar: CGFloat = 70

  /// Phone and a compact iPad window: the key window's bars, plus the bottom tab bar.
  /// A regular iPad width has a sidebar instead, so the container's own insets are the whole chrome.
  static var pages: EdgeInsets { pages(regularWidth: false, container: EdgeInsets()) }

  static func pages(regularWidth: Bool, container: EdgeInsets) -> EdgeInsets {
    if regularWidth {
      // The pager runs under the sidebar, so a page's text keeps clear of it and centres in what is left.
      return container
    }
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first { $0.isKeyWindow }?.safeAreaInsets
    return EdgeInsets(
      top: window?.top ?? 59, leading: 0, bottom: (window?.bottom ?? 34) + tabBar, trailing: 0)
  }
}
