import Foundation
import os

/// The refresh the background task and the foreground share: fetch the feed,
/// keep it for the next launch, reschedule the daily notification, post the
/// edition, trending and weekly banners that are due, save the digest's
/// stories, and warm the image cache for the digest.
/// The saved stories open whole with no connection, not only as the feed's
/// short copy.
public enum RefreshJob {
  /// BGTaskSchedulerPermittedIdentifiers in project.yml.
  public static let taskID = "oneni.aidr.app.refresh"
  public static let prefetchLimit = 16

  private static let log = Logger(subsystem: "oneni.aidr.app", category: "refresh")

  /// The language the reader chose in Settings, else the phone's.
  @MainActor
  public static func readerLang() -> Lang { ReaderPrefsStore.shared.prefs.language.resolve() }

  /// AIDR_API_BASE points the app at another origin, as TodayStore does. The
  /// App Store fixture answers on an origin that never resolves.
  public static func defaultClient() -> APIClient {
    if AppStoreFixture.isRequested { return APIClient(base: AppStoreFixture.base) }
    if let raw = ProcessInfo.processInfo.environment["AIDR_API_BASE"], let base = URL(string: raw) {
      return APIClient(base: base)
    }
    return APIClient()
  }

  /// The images Today asks for: each digest row's thumbnail through the site's
  /// /api/thumb, the same URL the row requests, so a prefetched response answers
  /// it from URLCache. A background refresh never contacts a publisher's host itself.
  public static func prefetchURLs(
    _ feed: Feed, lang: Lang, base: URL = APIClient.production, limit: Int = RefreshJob.prefetchLimit
  ) -> [URL] {
    var seen = Set<URL>()
    return ThumbURL.digest(feed, lang: lang, base: base).sorted { $0.key < $1.key }.prefix(limit).map(\.value)
      .filter { seen.insert($0).inserted }
  }

  /// The digest's stories, in reading order: the first story of each bullet.
  public static func digestStoryIDs(_ feed: Feed, lang: Lang, limit: Int = RefreshJob.prefetchLimit) -> [String] {
    var seen = Set<String>()
    return Digest.bullets(feed.tldr, lang: lang).compactMap(\.itemIds.first)
      .filter { seen.insert($0).inserted }
      .prefix(limit).map { $0 }
  }

  /// True when the edition is current: fresh in the cache, or fetched now. A
  /// failure keeps the saved edition and the pending notifications as they are.
  /// The feed comes from `ContentClient`: a copy checked in the last two
  /// minutes is used as is, an older one is revalidated with its ETag, and a
  /// second caller while one is in flight awaits it instead of asking again.
  @MainActor
  @discardableResult
  public static func run(
    content: ContentClient = .live,
    notifier: NotifyScheduler = .shared,
    lang: Lang = RefreshJob.readerLang(),
    session: URLSession = .shared,
    force: Bool = false
  ) async -> Bool {
    let feed: Feed
    do {
      let loaded: ContentFetch?
      if force {
        loaded = try await content.fetch(.feed)
      } else {
        loaded = try await content.load(.feed)
      }
      guard let loaded else { return false }
      feed = try await decodeFeed(loaded.data)
    } catch {
      log.error("refresh failed: \(error.localizedDescription, privacy: .public)")
      return false
    }
    await notifier.rescheduleIfEnabled(feed: feed, lang: lang)
    await notifier.noteEditionReady(feed: feed, lang: lang)
    await notifier.noteTrending(feed: feed, lang: lang)
    let archive = ArchiveClient(content: content)
    await notifier.noteWeekly(lang: lang) { week in try await archive.fetchWeek(week)?.value }
    await saveStories(digestStoryIDs(feed, lang: lang), content: content)
    await prefetch(prefetchURLs(feed, lang: lang, base: content.api.base), session: session)
    return true
  }

  /// Reschedules from the saved edition, fetching one when there is none.
  @MainActor
  public static func reschedule(
    content: ContentClient = .live, notifier: NotifyScheduler = .shared, lang: Lang = RefreshJob.readerLang()
  ) async {
    if let saved = content.cachedFeed() {
      await notifier.rescheduleIfEnabled(feed: saved.value, lang: lang)
    } else {
      await run(content: content, notifier: notifier, lang: lang)
    }
  }

  /// A 343 KB feed decodes in a few milliseconds; they are not the main actor's to spend.
  nonisolated static func decodeFeed(_ data: Data) async throws -> Feed {
    try APIClient.decode(Feed.self, from: data)
  }

  /// Stories go through the content cache, so a copy checked in the last ten
  /// minutes costs nothing and an older one is revalidated with its ETag. Text
  /// first: it is what a reader needs offline, and it is small.
  static func saveStories(_ ids: [String], content: ContentClient) async {
    var rest = ids[...]
    while !rest.isEmpty, !Task.isCancelled {
      let batch = Array(rest.prefix(4))
      rest = rest.dropFirst(4)
      await withTaskGroup(of: Void.self) { group in
        for id in batch {
          group.addTask { _ = try? await content.load(.story(id)) }
        }
      }
    }
  }

  /// Four at a time, stopping when the task is cancelled (a background task has about 30 seconds).
  static func prefetch(_ urls: [URL], session: URLSession) async {
    var rest = urls[...]
    while !rest.isEmpty, !Task.isCancelled {
      let batch = Array(rest.prefix(4))
      rest = rest.dropFirst(4)
      await withTaskGroup(of: Void.self) { group in
        for url in batch {
          group.addTask { _ = try? await session.data(from: url) }
        }
      }
    }
  }
}
