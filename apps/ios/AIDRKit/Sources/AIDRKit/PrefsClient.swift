import Foundation

public enum PrefsSyncError: Error, Equatable {
  /// No session token, or the server refused it.
  case unauthorized
  case missingETag
}

/// `GET/PUT /api/me/prefs` with the Clerk session token. Only the signed-in
/// app calls it. It goes around `APIClient.send`, so the day's open marker
/// (`X-AIDR-Seen`) never travels with an account token, and it carries no
/// analytics id.
public struct PrefsClient: PrefsRemote {
  public typealias TokenSource = @Sendable @MainActor () async throws -> String?

  let api: APIClient
  let token: TokenSource

  public init(api: APIClient, token: @escaping TokenSource) {
    self.api = api
    self.token = token
  }

  /// The production origin, offline under `AIDR_OFFLINE=1` in debug runs.
  public static func live(token: @escaping TokenSource) -> PrefsClient {
    PrefsClient(api: APIClient(offline: DebugHooks.offline(), seen: nil), token: token)
  }

  static let path = "api/me/prefs"

  public func fetch() async throws -> RemotePrefs? {
    let (data, http) = try await perform(try await makeRequest("GET"))
    switch http.statusCode {
    case 200: return try remote(data, http)
    case 404: return nil
    case 401: throw PrefsSyncError.unauthorized
    default: throw APIError.http(status: http.statusCode)
    }
  }

  public func store(_ doc: PrefsDocument, ifMatch etag: String?) async throws -> PrefsStoreOutcome {
    var put = try await makeRequest("PUT")
    put.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let etag {
      put.setValue(etag, forHTTPHeaderField: "If-Match")
    } else {
      put.setValue("*", forHTTPHeaderField: "If-None-Match")
    }
    put.httpBody = try JSONEncoder().encode(doc)
    let (data, http) = try await perform(put)
    switch http.statusCode {
    case 200:
      return .stored(try remote(data, http))
    case 412:
      struct Conflict: Decodable { let current: PrefsDocument? }
      let current = try JSONDecoder().decode(Conflict.self, from: data).current
      guard let current else { return .conflict(nil) }
      guard let etag = http.value(forHTTPHeaderField: "ETag") else { throw PrefsSyncError.missingETag }
      return .conflict(RemotePrefs(doc: current, etag: etag))
    case 410:
      return .gone
    case 401:
      throw PrefsSyncError.unauthorized
    default:
      throw APIError.http(status: http.statusCode)
    }
  }

  func makeRequest(_ method: String) async throws -> URLRequest {
    if api.offline { throw URLError(.notConnectedToInternet) }
    guard let token = try await token() else { throw PrefsSyncError.unauthorized }
    var request = api.urlRequest(Self.path)
    request.httpMethod = method
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return request
  }

  private func perform(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (data, response) = try await api.session.data(for: request)
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    return (data, http)
  }

  private func remote(_ data: Data, _ http: HTTPURLResponse) throws -> RemotePrefs {
    guard let etag = http.value(forHTTPHeaderField: "ETag") else { throw PrefsSyncError.missingETag }
    return RemotePrefs(doc: try JSONDecoder().decode(PrefsDocument.self, from: data), etag: etag)
  }
}
