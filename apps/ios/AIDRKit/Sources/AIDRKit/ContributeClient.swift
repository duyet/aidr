import Foundation

/// The install id sent with a story suggestion. Created once and kept, so a
/// later sign-in can attach those suggestions to the account.
public enum AnonymousInstallID {
  public static let key = "aidr.contribute.id"

  public static func current(_ defaults: UserDefaults = .standard) -> String {
    if let saved = defaults.string(forKey: key), UUID(uuidString: saved) != nil {
      return saved.lowercased()
    }
    let id = UUID().uuidString.lowercased()
    defaults.set(id, forKey: key)
    return id
  }
}

public enum ContributionResult: Sendable, Equatable {
  case sent
  case rejected(String)
  case failed
}

public struct ContributeClient: Sendable {
  let api: APIClient

  public init(api: APIClient) {
    self.api = api
  }

  public static let live = ContributeClient(api: APIClient(offline: DebugHooks.offline(), seen: nil))

  public func request(url: URL, anonymousID: String, token: String?) -> URLRequest? {
    guard UUID(uuidString: anonymousID) != nil,
      let data = try? JSONSerialization.data(
        withJSONObject: ["anonymous_id": anonymousID.lowercased(), "url": url.absoluteString],
        options: [.sortedKeys]
      )
    else { return nil }
    var request = api.urlRequest("api/contribute")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 15
    if let token, !token.isEmpty {
      request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    }
    return request
  }

  public func send(url: URL, anonymousID: String, token: String?) async -> ContributionResult {
    #if DEBUG
    // UI tests pass this so the sheet can show a sent confirmation without the live API.
    if ProcessInfo.processInfo.arguments.contains("-aidr.contribute.stub") { return .sent }
    #endif
    guard let request = request(url: url, anonymousID: anonymousID, token: token) else {
      return .rejected("invalid_url")
    }
    if api.offline { return .failed }
    do {
      let (data, response) = try await api.session.data(for: request)
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      if (200..<300).contains(status) { return .sent }
      if status == 429 { return .rejected("rate_limited") }
      if let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let code = object["error"] as? String
      {
        return .rejected(code)
      }
      return .failed
    } catch {
      return .failed
    }
  }
}

public enum ContributeLink {
  public static func parse(_ text: String) -> URL? {
    let tokens = text.split(whereSeparator: \.isWhitespace).map(String.init)
    let token = tokens.first(where: { $0.lowercased().hasPrefix("http") }) ?? (tokens.count == 1 ? tokens[0] : "")
    guard !token.isEmpty else { return nil }
    let candidate = token.contains("://") ? token : "https://" + token
    guard let url = URL(string: candidate), let scheme = url.scheme?.lowercased(),
      scheme == "http" || scheme == "https", let host = url.host(), host.contains(".")
    else { return nil }
    return url
  }

  public static func choose(urls: [String], texts: [String]) -> URL? {
    for raw in urls {
      if let url = parse(raw) { return url }
    }
    for raw in texts {
      if let url = parse(raw) { return url }
    }
    return nil
  }
}
