import Foundation

/// GET /api/calendar?month=YYYY-MM: one month of the edition calendar, the
/// data behind aidr.today/calendar, in one request.
public struct ArchiveMonth: Decodable, Sendable, Equatable {
  public struct Day: Decodable, Sendable, Equatable {
    public let date: String
    public let count: Int
    public let leadId: String?
    public let title: String
    /// nil when the lead is not translated. Never stands in for English.
    public let titleVi: String?

    enum CodingKeys: String, CodingKey {
      case date, count, title
      case leadId = "lead_id"
      case titleVi = "title_vi"
    }
  }

  public let month: String
  public let days: [Day]

  /// One summary per edition day. A Vietnamese reader of an untranslated
  /// lead gets the count without a headline, never the English title.
  public func summaries(lang: Lang) -> [ArchiveDaySummary] {
    days.map {
      ArchiveDaySummary(
        date: $0.date, count: $0.count, leadId: $0.leadId,
        leadTitle: lang == .vi ? $0.titleVi : $0.title)
    }
  }
}

extension ArchiveClient {
  static func monthFile(_ month: String) -> String { "month-\(month).json" }

  public func monthFetchedAt(_ month: String) -> Date? {
    cache.fetchedAt(Self.monthFile(month))
  }

  public func cachedMonth(_ month: String) -> ArchiveMonth? {
    cache.read(Self.monthFile(month)).flatMap { try? JSONDecoder().decode(ArchiveMonth.self, from: $0) }
  }

  public func fetchMonth(_ month: String) async throws -> ArchiveMonth {
    let (data, status) = try await get(
      "api/calendar", query: [URLQueryItem(name: "month", value: month)], accept: "application/json")
    guard status == 200 else { throw APIError.http(status: status) }
    let decoded = try JSONDecoder().decode(ArchiveMonth.self, from: data)
    cache.write(data, name: Self.monthFile(month))
    return decoded
  }
}
