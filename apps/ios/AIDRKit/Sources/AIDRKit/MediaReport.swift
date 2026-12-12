import Foundation

public enum MediaReportKind: String, Sendable {
  case image
  case video
}

public struct MediaReporter: Sendable {
  let api: APIClient

  public init(api: APIClient = APIClient(seen: nil)) {
    self.api = api
  }

  public static let live = MediaReporter()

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

  public func send(itemID: String, kind: MediaReportKind, url: URL) async -> Bool {
    guard let request = request(itemID: itemID, kind: kind, url: url),
      let (_, response) = try? await api.session.data(for: request),
      let status = (response as? HTTPURLResponse)?.statusCode
    else { return false }
    return (200..<300).contains(status)
  }
}
