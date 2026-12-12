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
