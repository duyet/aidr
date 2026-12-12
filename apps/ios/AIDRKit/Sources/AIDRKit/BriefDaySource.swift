import Foundation

public protocol BriefDaySource: Sendable {
  func cached(_ date: String) async -> BriefDayData?
  func fetch(_ date: String) async throws -> BriefDayData?
  func cachedItems(_ ids: [String]) async -> [String: Item]
  func items(_ ids: [String]) async -> [String: Item]
}

public struct ArchiveBriefSource: BriefDaySource {
  public let client: ArchiveClient
  public let lang: Lang

  public init(client: ArchiveClient, lang: Lang) {
    self.client = client
    self.lang = lang
  }

  public func cached(_ date: String) async -> BriefDayData? {
    guard let entry = client.content.cached(.day(date, lang)) else { return nil }
    return Self.parse(entry.data, date: date, lang: lang)
  }

  public func fetch(_ date: String) async throws -> BriefDayData? {
    guard let loaded = try await client.content.load(.day(date, lang)) else { return nil }
    return Self.parse(loaded.data, date: date, lang: lang)
  }

  static func parse(_ data: Data, date: String, lang: Lang) -> BriefDayData? {
    guard let text = String(data: data, encoding: .utf8) else { return nil }
    var video = BriefVideo.parse(markdown: text)
    video?.date = date
    return BriefDayData(day: ArchiveDay.parse(markdown: text, date: date, lang: lang), video: video)
  }

  public func cachedItems(_ ids: [String]) async -> [String: Item] {
    var out: [String: Item] = [:]
    for id in ids { if let item = await client.cachedStory(id) { out[id] = item } }
    return out
  }

  public func items(_ ids: [String]) async -> [String: Item] {
    await withTaskGroup(of: (String, Item?).self) { group in
      for id in ids {
        group.addTask {
          if let item = await client.cachedStory(id) { return (id, item) }
          return (id, await client.loadStory(id))
        }
      }
      var out: [String: Item] = [:]
      for await (id, item) in group { if let item { out[id] = item } }
      return out
    }
  }
}
