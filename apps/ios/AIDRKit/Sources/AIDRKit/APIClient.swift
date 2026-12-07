import Foundation

public enum APIError: Error, Equatable {
  case http(status: Int)
}

/// Who is asking, so the server can count requests per client. It sends the
/// app name and version, never a device or user identifier; the server keeps
/// only a per-client request count and the version.
public struct ClientIdentity: Sendable, Equatable {
  public let version: String
  public let build: String
  public let osVersion: String

  public init(version: String, build: String, osVersion: String) {
    self.version = version
    self.build = build
    self.osVersion = osVersion
  }

  public init(bundle: Bundle = .main, processInfo: ProcessInfo = .processInfo) {
    let info = bundle.infoDictionary ?? [:]
    let os = processInfo.operatingSystemVersion
    self.init(
      version: info["CFBundleShortVersionString"] as? String ?? "0.0.0",
      build: info["CFBundleVersion"] as? String ?? "0",
      osVersion: "\(os.majorVersion).\(os.minorVersion)"
    )
  }

  public static let headerName = "X-AIDR-Client"

  /// `ios/0.1.0+12`. The server accepts a numeric build only, so any other
  /// build string is left out rather than sent and rejected.
  public var header: String {
    let numeric = !build.isEmpty && build.allSatisfy { $0.isASCII && $0.isNumber }
    return "ios/\(version)" + (numeric ? "+\(build)" : "")
  }

  /// `AIDR-iOS/0.1.0 (build 12; iOS 26.5)`
  public var userAgent: String { "AIDR-iOS/\(version) (build \(build); iOS \(osVersion))" }
}

/// The public, unauthenticated JSON API of aidr.today.
public struct APIClient: Sendable {
  public static let production = URL(string: "https://aidr.today")!

  public let base: URL
  let session: URLSession
  public let identity: ClientIdentity
  /// Every call fails as with no connection. Pictures are not API calls and still load.
  let offline: Bool
  /// Announces the first open of a day. Nil counts nothing (tests, fixtures).
  let seen: SeenMarker?

  public init(
    base: URL = APIClient.production,
    session: URLSession = .shared,
    identity: ClientIdentity = ClientIdentity(),
    offline: Bool = false,
    seen: SeenMarker? = .shared
  ) {
    self.base = base
    self.session = session
    self.identity = identity
    self.offline = offline
    self.seen = seen
  }

  /// The origin caches a response publicly only when the query names one
  /// language; with none it answers `private, no-store` and URLCache cannot
  /// help. The feed and story bodies carry both languages (only `lang` and the
  /// permalink differ), so these requests always ask for `en` and the reader's
  /// language is applied at read time. VI never falls back to EN.
  static let neutralLang = URLQueryItem(name: "lang", value: Lang.en.rawValue)

  public static func decoder() -> JSONDecoder {
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return decoder
  }

  public static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
    try decoder().decode(type, from: data)
  }

  /// The compact edition, localised: its story fields are in `lang`.
  public func publicEdition(lang: Lang) async throws -> PublicEdition {
    try Self.decode(PublicEdition.self, from: await get("api/public", query: [URLQueryItem(name: "lang", value: lang.rawValue)]))
  }

  /// Every call goes through here, so each one names the app.
  public func urlRequest(_ path: String, query: [URLQueryItem] = []) -> URLRequest {
    var components = URLComponents(url: base.appending(path: path), resolvingAgainstBaseURL: false)!
    if !query.isEmpty { components.queryItems = query }
    var request = URLRequest(url: components.url!)
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue(identity.header, forHTTPHeaderField: ClientIdentity.headerName)
    request.setValue(identity.userAgent, forHTTPHeaderField: "User-Agent")
    request.timeoutInterval = 20
    return request
  }

  /// Waits before each retry of a transient failure: one flaky request on a
  /// bad connection should not leave a screen empty.
  static let retryDelays: [Duration] = [.milliseconds(400), .milliseconds(1200)]

  /// `session.data` that retries a dropped or timed-out connection and a 5xx
  /// answer, then gives up with the last error or response. Any other status
  /// (404 included) is an answer and returns at once.
  ///
  /// The first request of a day also carries `X-AIDR-Seen` (see `SeenMarker`).
  /// Retries repeat the same header; the day is stored only if the final answer
  /// is a 2xx, or a 304 for a revalidation, which the server also answered.
  func send(_ original: URLRequest) async throws -> (Data, URLResponse) {
    if offline { throw URLError(.notConnectedToInternet) }
    var request = original
    let mark = seen?.claim()
    if let mark { request.setValue(mark.rawValue, forHTTPHeaderField: SeenMarker.headerName) }
    do {
      let result = try await attempt(request)
      if mark != nil {
        let status = (result.1 as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) || status == 304 { seen?.confirm() } else { seen?.release() }
      }
      return result
    } catch {
      if mark != nil { seen?.release() }
      throw error
    }
  }

  private func attempt(_ request: URLRequest) async throws -> (Data, URLResponse) {
    for delay in Self.retryDelays {
      do {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (500..<600).contains(http.statusCode) else {
          return (data, response)
        }
      } catch let error as URLError where Self.isTransient(error) {}
      try await Task.sleep(for: delay)
    }
    return try await session.data(for: request)
  }

  static func isTransient(_ error: URLError) -> Bool {
    switch error.code {
    // Offline is not transient: the screen shows its saved copy at once.
    case .timedOut, .networkConnectionLost, .cannotConnectToHost: true
    default: false
    }
  }

  func get(_ path: String, query: [URLQueryItem] = []) async throws -> Data {
    let (data, response) = try await send(urlRequest(path, query: query))
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else { throw APIError.http(status: status) }
    return data
  }
}
