import Foundation

/// Where the endless list reads older days from. A protocol so the walk is
/// tested without a network.
public protocol BriefDaySource: Sendable {
  /// The day as last saved on the phone, or nil.
  func cached(_ date: String) async -> BriefDayData?
  /// The day from the network. Nil when the day has no edition (404).
  func fetch(_ date: String) async throws -> BriefDayData?
  /// Stories already saved on the phone, keyed by 8-character id.
  func cachedItems(_ ids: [String]) async -> [String: Item]
  /// Stories from the network (and the phone), keyed by 8-character id. A story
  /// that fails to load is left out.
  func items(_ ids: [String]) async -> [String: Item]
}

/// The archive client as a source: the day's Markdown twin and its stories,
/// both kept on disk by ArchiveClient, so a day seen once opens offline.
public struct ArchiveBriefSource: BriefDaySource {
  public let client: ArchiveClient
  public let lang: Lang

  public init(client: ArchiveClient = ArchiveClient(), lang: Lang) {
    self.client = client
    self.lang = lang
  }

  public func cached(_ date: String) async -> BriefDayData? {
    guard let day = client.cachedDay(date, lang: lang) else { return nil }
    return BriefDayData(day: day, video: video(date))
  }

  public func fetch(_ date: String) async throws -> BriefDayData? {
    guard let day = try await client.fetchDay(date, lang: lang) else { return nil }
    return BriefDayData(day: day, video: video(date))
  }

  /// The day's video, read from the Markdown just saved.
  private func video(_ date: String) -> BriefVideo? {
    guard let data = client.cache.read(ArchiveClient.dayFile(date, lang)),
      let text = String(data: data, encoding: .utf8), var video = BriefVideo.parse(markdown: text)
    else { return nil }
    video.date = date
    return video
  }

  public func cachedItems(_ ids: [String]) async -> [String: Item] {
    var out: [String: Item] = [:]
    for id in ids { if let item = client.cachedStory(id) { out[id] = item } }
    return out
  }

  public func items(_ ids: [String]) async -> [String: Item] {
    await withTaskGroup(of: (String, Item?).self) { group in
      for id in ids {
        group.addTask {
          if let item = client.cachedStory(id) { return (id, item) }
          return (id, await client.loadStory(id))
        }
      }
      var out: [String: Item] = [:]
      for await (id, item) in group { if let item { out[id] = item } }
      return out
    }
  }
}
