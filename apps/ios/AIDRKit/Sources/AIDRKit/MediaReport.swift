import Foundation

/// What a reader reports as bad on a story: its picture or one of its videos.
public enum MediaReportKind: String, Sendable {
  case image
  case video
}

/// One report of a bad story picture or video, sent to `POST /api/report`.
/// The server keeps one row per story, media URL and reader network; the owner
/// reads them in the admin API and the `list_media_reports` MCP tool.
public struct MediaReporter: Sendable {
  let api: APIClient

  public init(api: APIClient = APIClient(seen: nil)) {
    self.api = api
  }

  public static let live = MediaReporter()

  /// The POST for one report. Not a content call: it goes around
  /// `APIClient.send`, which would use up the day's open marker.
  public func request(itemID: String, kind: MediaReportKind, url: URL) -> URLRequest? {
    let body = ["item_id": itemID, "kind": kind.rawValue, "url": url.absoluteString]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) else { return nil }
    var request = api.urlRequest("api/report")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 15
    return request
  }

  /// True when the server took the report. A repeat of the same report is
  /// taken too; a full daily allowance or no connection is false.
  public func send(itemID: String, kind: MediaReportKind, url: URL) async -> Bool {
    guard let request = request(itemID: itemID, kind: kind, url: url),
      let (_, response) = try? await api.session.data(for: request),
      let status = (response as? HTTPURLResponse)?.statusCode
    else { return false }
    return (200..<300).contains(status)
  }
}
