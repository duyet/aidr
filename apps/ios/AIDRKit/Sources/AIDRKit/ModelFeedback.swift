import Foundation

/// A note about a model page. It goes out as reader feedback, with no story id:
/// a model key is not a published story, and the report route rejects one.
public struct ModelFeedback: Sendable {
  let api: APIClient

  public init(api: APIClient = APIClient(seen: nil)) {
    self.api = api
  }

  public static let live = ModelFeedback()

  public static let maxNote = 500

  /// "Model Fern-3 (fernlab): Missing logo", clipped to the note limit.
  public static func note(family: String, org: String, reason: String) -> String {
    let text = "Model \(family) (\(org)): \(reason)"
    if text.count <= maxNote { return text }
    return String(text.prefix(maxNote))
  }

  public func request(note: String) -> URLRequest? {
    let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, trimmed.count <= Self.maxNote else { return nil }
    let body: [String: Any] = [
      "v": 2,
      "target": "feedback",
      "reason": "other",
      "note": trimmed,
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) else { return nil }
    var request = api.urlRequest("api/report")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 15
    return request
  }

  public func send(note: String) async -> Bool {
    guard let request = request(note: note),
      let (_, response) = try? await api.session.data(for: request),
      let status = (response as? HTTPURLResponse)?.statusCode
    else { return false }
    return (200..<300).contains(status)
  }
}
