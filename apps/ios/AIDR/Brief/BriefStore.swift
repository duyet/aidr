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
  private let api: APIClient
  private let snapshots: SnapshotStore
  private let readDaysStore: BriefReadDaysStore
  private let environment: [String: String]

  init(
    lang: Lang, api: APIClient = BriefStore.client(), snapshots: SnapshotStore = SnapshotStore(),
    readDaysStore: BriefReadDaysStore = BriefReadDaysStore(),
    environment: [String: String] = ProcessInfo.processInfo.environment
  ) {
    self.lang = lang
    self.api = api
    self.snapshots = snapshots
    self.readDaysStore = readDaysStore
    self.environment = environment
    feed = snapshots.load()
    readDays = readDaysStore.load()
  }

  /// AIDR_API_BASE points the app at another origin, as in TodayStore.
  nonisolated static func client() -> APIClient {
    if let raw = ProcessInfo.processInfo.environment["AIDR_API_BASE"], let base = URL(string: raw) {
      return APIClient(base: base)
    }
    return APIClient()
  }

  /// Test hooks, like AIDR_API_BASE: AIDR_BRIEF_NO_IMAGES draws every page
  /// with the gradient, AIDR_BRIEF_VIDEO_DATE reads that day's video (the UI
  /// test needs a day that has one; the page then names that day).
  var deck: BriefDeck {
    guard let feed else { return BriefDeck(pages: [], date: nil, learned: []) }
    return BriefDeck.build(feed: feed, lang: lang, video: video, withImages: withImages)
  }

  var withImages: Bool { Self.imagesEnabled(environment) }

  nonisolated static func imagesEnabled(
    _ environment: [String: String] = ProcessInfo.processInfo.environment
  ) -> Bool {
    environment["AIDR_BRIEF_NO_IMAGES"] != "1"
  }

  func refresh() async {
    guard !isRefreshing else { return }
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      let (fresh, data) = try await api.feed(days: 3)
      feed = fresh
      refreshFailed = false
      try? snapshots.save(data)
    } catch {
      refreshFailed = true
    }
    await refreshVideo()
  }

  /// The brief's own day and language only. A day with no video leaves the
  /// brief without the page; a failed read keeps a video already found for
  /// this same day, and never one from another day. The feed failure above
  /// is what tells the reader they are offline.
  private func refreshVideo() async {
    guard let date = environment["AIDR_BRIEF_VIDEO_DATE"] ?? feed?.tldr?.date else { return }
    do {
      video = try await api.dayVideo(date: date, lang: lang)
    } catch {
      if video?.date != date { video = nil }
    }
  }

  /// The end page appeared: today counts as read.
  func finish(now: Date = .now) {
    readDays.recordFinished(on: BriefReadDays.key(for: now))
    readDaysStore.save(readDays)
  }
}
