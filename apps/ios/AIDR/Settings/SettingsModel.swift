import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class SettingsModel {
  enum TestState { case idle, sending, sent, failed }

  private(set) var authorization: NotifyAuthorization = .notDetermined
  private(set) var test: TestState = .idle
  private(set) var editionUpdated: Date?
  private(set) var storedBytes: Int?
  private(set) var lastChecked: Date?
  private(set) var inventory: ContentInventory?
  /// The top story of the saved edition, for the preview on the Look page.
  private(set) var previewItem: Item?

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
    let feed = await content.savedFeed()?.value
    editionUpdated = feed?.updatedDate
    previewItem = feed?.days.first?.items.first
  }

  func refreshStorage() async {
    let content = self.content
    storedBytes = await Task.detached { content.cache.size() + ImagePipeline.shared.diskBytes }.value
    inventory = await Task.detached { content.cache.inventory() }.value
    lastChecked = content.cache.readMeta(.feed)?.validatedAt
  }

  func clearStorage() async {
    let content = self.content
    await Task.detached {
      content.cache.clear()
      ImagePipeline.shared.clearCaches()
    }.value
    editionUpdated = nil
    await refreshStorage()
  }

  func requestPermission() async -> Bool {
    let granted = await scheduler.enable()
    authorization = granted ? .authorized : .denied
    return granted
  }

  /// Turns notifications on or off. False when iPhone does not allow them.
  func setNotify(_ on: Bool, lang: Lang) async -> Bool {
    guard on, await requestPermission() else {
      UserDefaults.standard.set(false, forKey: SettingsKey.notifyEnabled)
      cancel()
      return false
    }
    UserDefaults.standard.set(true, forKey: SettingsKey.notifyEnabled)
    await reschedule(lang: lang)
    return true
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
