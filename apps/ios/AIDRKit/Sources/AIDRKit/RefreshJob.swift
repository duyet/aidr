import Foundation
import os

/// The refresh the background task and the foreground share: fetch the feed,
/// keep it for the next launch, reschedule the daily notification, post the
/// edition, trending and weekly banners that are due, save the digest's
/// stories, and warm the image cache for the digest (not in Low Power Mode).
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

  /// The production client. Debug builds can swap in the App Store fixture's
  /// origin (it never resolves) or an offline client; Release has neither.
  public static func defaultClient() -> APIClient {
    if let base = DebugHooks.fixtureBase { return APIClient(base: base, seen: nil) }
    return APIClient(offline: DebugHooks.offline())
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
  /// The feed comes from `ContentClient.feed`: a copy checked in the last two
  /// minutes is used as is, an older one is revalidated with its ETag, a
  /// second caller while one is in flight awaits it instead of asking again,
  /// and the screens reuse the body this run decoded.
  @MainActor
  @discardableResult
  public static func run(
    content: ContentClient = .live,
    notifier: NotifyScheduler = .shared,
    lang: Lang = RefreshJob.readerLang(),
    session: URLSession = .shared,
    force: Bool = false,
    lowPower: Bool = ProcessInfo.processInfo.isLowPowerModeEnabled
  ) async -> Bool {
    let feed: Feed
    do {
      feed = try await content.feed(force: force).value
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
    if !lowPower { await prefetch(prefetchURLs(feed, lang: lang, base: content.api.base), session: session) }
    return true
  }

  /// Reschedules from the saved edition, fetching one when there is none.
  @MainActor
  public static func reschedule(
    content: ContentClient = .live, notifier: NotifyScheduler = .shared, lang: Lang = RefreshJob.readerLang()
  ) async {
    if let saved = await content.savedFeed() {
      await notifier.rescheduleIfEnabled(feed: saved.value, lang: lang)
    } else {
      await run(content: content, notifier: notifier, lang: lang)
    }
  }

  /// Saves the stories the phone does not have yet. One already saved is not
  /// asked for again, whatever its age: the story screen revalidates it when
  /// it opens. Text first: it is what a reader needs offline, and it is small.
  static func saveStories(_ ids: [String], content: ContentClient) async {
    var rest = ids.filter { !content.cache.contains(.story($0)) }[...]
    while !rest.isEmpty, !Task.isCancelled {
      let batch = Array(rest.prefix(4))
      rest = rest.dropFirst(4)
      await withTaskGroup(of: Void.self) { group in
        for id in batch {
          group.addTask { _ = try? await content.load(.story(id), allowsConstrained: false) }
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
          group.addTask {
            var request = URLRequest(url: url)
            request.allowsConstrainedNetworkAccess = false
            _ = try? await session.data(for: request)
          }
        }
      }
    }
  }
}
