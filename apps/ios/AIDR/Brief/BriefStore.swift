import AIDRKit
import Foundation
import Observation

/// Today's brief: the cached edition paints at once, then the feed and the
/// day video refresh. The days read live here so a page can finish one.
@MainActor
@Observable
final class BriefStore {
  private(set) var feed: Feed?
  private(set) var video: BriefVideo?
  private(set) var isRefreshing = false
  /// Set when the last refresh failed; the brief keeps the cached feed.
  private(set) var refreshFailed = false
  private(set) var readDays: BriefReadDays

  let lang: Lang
  private let content: ContentClient
  private let readDaysStore: BriefReadDaysStore
  private let environment: [String: String]

  init(
    lang: Lang, content: ContentClient = .live,
    readDaysStore: BriefReadDaysStore = BriefReadDaysStore(),
    environment: [String: String] = ProcessInfo.processInfo.environment
  ) {
    self.lang = lang
    self.content = content
    self.readDaysStore = readDaysStore
    self.environment = environment
    feed = content.decodedFeed()?.value
    readDays = readDaysStore.load()
  }

  var deck: BriefDeck {
    guard let feed else { return BriefDeck(pages: [], date: nil, learned: []) }
    // Read from the observable store, so the deck rebuilds when the reader's interests change.
    return BriefDeck.build(
      feed: feed, lang: lang, video: video, withImages: withImages,
      interests: ReaderPrefsStore.shared.prefs.interests,
      onlyMyTopics: ReaderPrefsStore.shared.prefs.onlyMyTopics)
  }

  var withImages: Bool { Self.imagesEnabled(environment) }

  /// Debug builds: AIDR_BRIEF_NO_IMAGES=1 draws every page with the gradient.
  nonisolated static func imagesEnabled(
    _ environment: [String: String] = ProcessInfo.processInfo.environment
  ) -> Bool {
    #if DEBUG
    return environment["AIDR_BRIEF_NO_IMAGES"] != "1"
    #else
    return true
    #endif
  }

  /// Paints the saved edition first when the store was built before it was
  /// decoded. Then a feed the server confirmed in the last two minutes is used
  /// as is, and a request already in flight (the launch refresh, Today's) is joined.
  func refresh() async {
    if feed == nil, let saved = await content.savedFeed() { feed = saved.value }
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      let loaded = try await content.feed()
      if loaded.value != feed { feed = loaded.value }
      refreshFailed = false
    } catch {
      refreshFailed = true
    }
    await refreshVideo()
  }

  /// The brief's own day and language only. Today's video comes with the
  /// feed; a feed without the field (an older server, a saved copy) falls back
  /// to the day's Markdown page. A day with no video leaves the brief without
  /// the page; a failed read keeps a video already found for this same day,
  /// and never one from another day. The feed failure above is what tells the
  /// reader they are offline.
  private func refreshVideo() async {
    guard let date = videoDate else { return }
    if let day = feed?.days.first(where: { $0.date == date }), day.videos != nil {
      video = day.video(in: lang)
      return
    }
    do {
      video = try await content.dayVideo(date: date, lang: lang)
    } catch {
      if video?.date != date { video = nil }
    }
  }

  /// Debug builds: AIDR_BRIEF_VIDEO_DATE reads that day's video (the UI test
  /// needs a day that has one; the page then names that day).
  private var videoDate: String? {
    #if DEBUG
    if let date = environment["AIDR_BRIEF_VIDEO_DATE"] { return date }
    #endif
    return feed?.tldr?.date
  }

  /// The end page appeared: today counts as read.
  func finish(now: Date = .now) {
    readDays.recordFinished(on: BriefReadDays.key(for: now))
    readDaysStore.save(readDays)
  }
}
