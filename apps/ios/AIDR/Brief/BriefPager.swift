import AIDRKit
import SwiftUI
import UIKit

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

  @State private var page: String?
  @State private var settled: String?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.horizontalSizeClass) private var widthClass
  @Environment(\.dynamicTypeSize) private var typeSize
  @AppStorage(SettingsKey.feedStyle) private var feedStyleRaw = FeedStyle.automatic.rawValue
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
    let saved = BriefResume.pageId.flatMap { id in flow.contains(id) ? id : nil }
    _page = State(initialValue: saved)
  }

  private var pages: [BriefPage] { flow.pages }
  private var currentId: String { page ?? flow.ids.first ?? "" }
  private var current: BriefPage? { flow.page(withId: currentId) }

  private var onArtwork: Bool { Self.isArtwork(current) }

  private var settledOnArtwork: Bool {
    let id = settled ?? currentId
    return Self.isArtwork(flow.page(withId: id))
  }

  private static func isArtwork(_ page: BriefPage?) -> Bool {
    switch page {
    case .video: true
    case .story(let story): BriefPictureKinds.kind(for: story) == .photo
    default: false
    }
  }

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
      .scrollPosition(id: $page)
      .scrollIndicators(.hidden)
      .ignoresSafeArea()
      .onScrollPhaseChange { _, phase in
        if phase == .idle { settle() }
      }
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
    .onChange(of: flow.ids) { old, new in
      keepPlace(old: old, new: new)
      followNewDay(old: old, new: new)
    }
    .task(id: dwellPage) {
      guard let id = dwellPage, case .story(let story)? = flow.page(withId: id),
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

  private var dwellPage: String? { isFront && scenePhase == .active ? settled : nil }

  private func settle() {
    let id = currentId
    if settled != id { settled = id }
  }

  private func open(_ id: String) {
    guard flow.contains(id) else { return }
    withAnimation(reduceMotion ? nil : .smooth) { page = id }
    if reduceMotion { settle() }
  }

  private func keepPlace(old: [String], new: [String]) {
    guard let current = page, !new.contains(current), let index = old.firstIndex(of: current) else { return }
    let next = old[(index + 1)...].first(where: { new.contains($0) }) ?? new.last
    var transaction = Transaction()
    transaction.disablesAnimations = true
    withTransaction(transaction) { page = next }
    settle()
  }

  private func followNewDay(old: [String], new: [String]) {
    guard settled == "tail", let first = new.first(where: { !old.contains($0) && $0 != "tail" }) else { return }
    withAnimation(reduceMotion ? nil : .smooth) { page = first }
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
        header: header, lang: lang, readCount: readCounts[header.date] ?? 0, insets: insets, columns: columns,
        onOpen: open)
    case .tail(let state):
      BriefTailPage(state: state, lang: lang, insets: insets, onRetry: onRetry)
    }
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
