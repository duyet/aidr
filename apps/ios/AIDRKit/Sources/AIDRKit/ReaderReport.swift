import Foundation

public enum ReportTarget: String, Sendable, CaseIterable {
  case summary, translation, picture, video, link, explain, feedback

  public var reasons: [String] {
    switch self {
    case .summary: ["wrong_fact", "wrong_number", "unclear", "too_long", "too_short"]
    case .translation: ["bad_translation", "wrong_fact", "english_left"]
    case .picture, .video: ["wrong_picture", "broken", "offensive"]
    case .link: ["broken", "paywall", "wrong_page"]
    case .explain: ["wrong"]
    case .feedback: ["bug", "idea", "other"]
    }
  }

  /// The body keys the server accepts for this target; it answers 400 to any other.
  var fields: Set<String> {
    switch self {
    case .summary, .translation: ["item_id", "lang", "length", "prompt_version"]
    case .picture, .video: ["item_id", "lang", "media_url"]
    case .link: ["item_id", "lang"]
    case .explain: ["item_id", "lang", "explain_kind", "provenance"]
    case .feedback: ["item_id", "note"]
    }
  }
}

/// A reader report in the v2 body of `POST /api/report`.
public struct ReaderReport: Sendable, Equatable {
  public var target: ReportTarget
  public var reason: String
  public var itemID: String?
  public var lang: Lang?
  public var length: ReaderSummaryLength?
  public var promptVersion: Int?
  public var mediaURL: URL?
  public var explainKind: String?
  public var provenance: String?
  public var note: String?

  public init(
    target: ReportTarget, reason: String, itemID: String? = nil, lang: Lang? = nil,
    length: ReaderSummaryLength? = nil, promptVersion: Int? = nil, mediaURL: URL? = nil,
    explainKind: String? = nil, provenance: String? = nil, note: String? = nil
  ) {
    self.target = target
    self.reason = reason
    self.itemID = itemID
    self.lang = lang
    self.length = length
    self.promptVersion = promptVersion
    self.mediaURL = mediaURL
    self.explainKind = explainKind
    self.provenance = provenance
    self.note = note
  }

  /// Nil when the reason does not belong to the target.
  var body: [String: Any]? {
    guard target.reasons.contains(reason) else { return nil }
    var body: [String: Any] = ["v": 2, "target": target.rawValue, "reason": reason]
    func put<Value>(_ key: String, _ value: Value?) {
      if let value, target.fields.contains(key) { body[key] = value }
    }
    put("item_id", itemID)
    put("lang", lang?.rawValue)
    put("length", length?.rawValue)
    put("prompt_version", promptVersion)
    put("media_url", mediaURL?.absoluteString)
    put("explain_kind", explainKind)
    put("provenance", provenance)
    put("note", note)
    return body
  }
}

public struct ReaderReporter: Sendable {
  let api: APIClient

  public init(api: APIClient = APIClient(seen: nil)) {
    self.api = api
  }

  public static let live = ReaderReporter()

  public func request(_ report: ReaderReport) -> URLRequest? {
    guard let body = report.body,
      let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
    else { return nil }
    var request = api.urlRequest("api/report")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 15
    return request
  }

  public func send(_ report: ReaderReport) async -> Bool {
    guard let request = request(report),
      let (_, response) = try? await api.session.data(for: request),
      let status = (response as? HTTPURLResponse)?.statusCode
    else { return false }
    return (200..<300).contains(status)
  }
}
