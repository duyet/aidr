import Foundation
import os

public enum RefreshJob {
  public static let taskID = "oneni.aidr.app.refresh"
  public static let prefetchLimit = 16

  private static let log = Logger(subsystem: "oneni.aidr.app", category: "refresh")

  @MainActor
  public static func readerLang() -> Lang { ReaderPrefsStore.shared.prefs.language.resolve() }

  public static func defaultClient() -> APIClient {
    if let base = DebugHooks.fixtureBase { return APIClient(base: base, seen: nil) }
    return APIClient(offline: DebugHooks.offline())
  }

  public static func prefetchURLs(
    _ feed: Feed, lang: Lang, base: URL = APIClient.production, limit: Int = RefreshJob.prefetchLimit
  ) -> [URL] {
    var seen = Set<URL>()
    return ThumbURL.digest(feed, lang: lang, base: base).sorted { $0.key < $1.key }.prefix(limit).map(\.value)
      .filter { seen.insert($0).inserted }
  }

  public static func digestStoryIDs(_ feed: Feed, lang: Lang, limit: Int = RefreshJob.prefetchLimit) -> [String] {
    var seen = Set<String>()
    return Digest.bullets(feed.tldr, lang: lang).compactMap(\.itemIds.first)
      .filter { seen.insert($0).inserted }
      .prefix(limit).map { $0 }
  }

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
      feed = try await content.feed(lang: lang, force: force).value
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
