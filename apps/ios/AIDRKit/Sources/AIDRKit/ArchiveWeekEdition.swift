import Foundation

public struct ArchiveWeekStory: Decodable, Sendable, Equatable, Identifiable {
  public var rank: Int
  public var itemId: String
  public var textEn: String?
  public var textVi: String?
  public var title: String?
  public var titleVi: String?
  public var category: String?
  public var source: String?
  public var imageUrl: String?

  public var id: String { itemId }

  public func title(in lang: Lang) -> String? {
    ArchiveWeekEdition.clean(lang == .vi ? titleVi : title)
  }

  public func text(in lang: Lang) -> String? {
    ArchiveWeekEdition.clean(lang == .vi ? textVi : textEn)
  }

  public func blurb(in lang: Lang) -> String? {
    guard let text = text(in: lang) else { return nil }
    return text.lowercased() == title(in: lang)?.lowercased() ? nil : text
  }
}

public struct ArchiveWeekEdition: Decodable, Sendable, Equatable {
  public var week: String
  public var issue: Int?
  public var startDate: String
  public var endDate: String
  public var introEn: String?
  public var introVi: String?
  public var stories: [ArchiveWeekStory]
  public var provisional: Bool?
  public var createdAt: Int64?

  public var updatedDate: Date? {
    createdAt.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) }
  }

  public var isProvisional: Bool { provisional == true }

  static func clean(_ value: String?) -> String? {
    guard let text = value?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
    return text
  }

  public func intro(in lang: Lang) -> String? { Self.clean(lang == .vi ? introVi : introEn) }

  public func stories(in lang: Lang) -> [ArchiveWeekStory] {
    stories.filter { $0.title(in: lang) != nil }.sorted { $0.rank < $1.rank }
  }

  public func lead(in lang: Lang) -> ArchiveWeekStory? { stories(in: lang).first }
}
