import AIDRKit
import Foundation
import Observation

/// What the notification rows show and do. The choices themselves live in UserDefaults.
@MainActor
@Observable
final class SettingsModel {
  enum TestState { case idle, sending, sent, failed }

  private(set) var authorization: NotifyAuthorization = .notDetermined
  private(set) var test: TestState = .idle
  /// When the saved edition was published (the feed's updatedAt, not when it was fetched).
  private(set) var editionUpdated: Date?
  /// Bytes the app keeps on disk, nil until measured.
  private(set) var storedBytes: Int?
  /// When the server last confirmed the saved feed (a fetch or a 304), not when it was published.
  private(set) var lastChecked: Date?
  /// What is saved, by kind, nil until counted.
  private(set) var inventory: ContentInventory?

  private let scheduler = NotifyScheduler.shared
  private let content = ContentClient.live

  func refreshAuthorization() async {
    if let hooked = SettingsHooks.notifyAuthorization {
      authorization = hooked
    } else {
      authorization = await scheduler.authorization()
    }
    await refreshEdition()
  }

  func refreshEdition() async {
    editionUpdated = await content.savedFeed()?.value.updatedDate
  }

  /// Walks the cache folder off the main actor.
  func refreshStorage() async {
    let content = self.content
    storedBytes = await Task.detached { content.cache.size() + ImagePipeline.shared.diskBytes }.value
    inventory = await Task.detached { content.cache.inventory() }.value
    // The meta line alone: reading the whole 0.8 MB feed for one date would stall the main actor.
    lastChecked = content.cache.readMeta(.feed)?.validatedAt
  }

  /// Removes every saved edition, story, day, week and month, and the picture caches. The next open fetches them again.
  func clearStorage() async {
    let content = self.content
    await Task.detached {
      content.cache.clear()
      ImagePipeline.shared.clearCaches()
    }.value
    editionUpdated = nil
    await refreshStorage()
  }

  /// Asks for permission the first time. False leaves the switch off.
  func requestPermission() async -> Bool {
    let granted = await scheduler.enable()
    authorization = granted ? .authorized : .denied
    return granted
  }

  func cancel() {
    scheduler.cancelDaily()
    test = .idle
  }

  func reschedule(lang: Lang) async {
    await RefreshJob.reschedule(content: content, notifier: scheduler, lang: lang)
  }

  func sendTest(lang: Lang) async {
    test = .sending
    let sent = await scheduler.sendTest(feed: await content.savedFeed()?.value, lang: lang)
    test = sent ? .sent : .failed
  }
}
