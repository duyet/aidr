import Foundation

/// GET /api/calendar?month=YYYY-MM: one month of the edition calendar, the
/// data behind aidr.today/calendar, in one request. Decode with `JSONDecoder()`
/// (the keys are named below), not `APIClient.decode`.
public struct ArchiveMonth: Decodable, Sendable, Equatable {
  public struct Day: Decodable, Sendable, Equatable {
    public let date: String
    public let count: Int
    public let leadId: String?
    public let title: String
    /// nil when the lead is not translated. Never stands in for English.
    public let titleVi: String?
    /// The lead's picture, one of its own images (what /api/thumb accepts).
    public let imageUrl: String?
    public let tags: [String]

    enum CodingKeys: String, CodingKey {
      case date, count, title, tags
      case leadId = "lead_id"
      case titleVi = "title_vi"
      case imageUrl = "image_url"
    }

    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      date = try c.decode(String.self, forKey: .date)
      count = try c.decode(Int.self, forKey: .count)
      leadId = try c.decodeIfPresent(String.self, forKey: .leadId)
      title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
      titleVi = try c.decodeIfPresent(String.self, forKey: .titleVi)
      imageUrl = try c.decodeIfPresent(String.self, forKey: .imageUrl)
      tags = try c.decodeLossy(String.self, forKey: .tags)
    }
  }

  public let month: String
  public let days: [Day]

  enum CodingKeys: String, CodingKey { case month, days }

  /// A day that fails to decode is dropped, not the month.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    month = try c.decode(String.self, forKey: .month)
    days = try c.decodeLossy(Day.self, forKey: .days)
  }

  /// One summary per edition day. A Vietnamese reader of an untranslated
  /// lead gets the count without a headline, never the English title.
  public func summaries(lang: Lang) -> [ArchiveDaySummary] {
    days.map {
      ArchiveDaySummary(
        date: $0.date, count: $0.count, leadId: $0.leadId,
        leadTitle: lang == .vi ? $0.titleVi : $0.title,
        leadImageUrl: $0.imageUrl, tags: $0.tags)
    }
  }
}
