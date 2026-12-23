import Foundation

public enum APIError: Error, Equatable {
  case http(status: Int)
}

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

  public var header: String {
    let numeric = !build.isEmpty && build.allSatisfy { $0.isASCII && $0.isNumber }
    return "ios/\(version)" + (numeric ? "+\(build)" : "")
  }

  public var userAgent: String { "AIDR-iOS/\(version) (build \(build); iOS \(osVersion))" }
}

public struct APIClient: Sendable {
  public static let production = URL(string: "https://aidr.today")!

  public let base: URL
  let session: URLSession
  public let identity: ClientIdentity
  let offline: Bool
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

  static let neutralLang = URLQueryItem(name: "lang", value: Lang.en.rawValue)

  public static func decoder() -> JSONDecoder {
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return decoder
  }

  public static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
    try decoder().decode(type, from: data)
  }

  public func publicEdition(lang: Lang) async throws -> PublicEdition {
    try Self.decode(PublicEdition.self, from: await get("api/public", query: [URLQueryItem(name: "lang", value: lang.rawValue)]))
  }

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

  func jsonRequest(_ method: String, _ path: String, body: some Encodable) throws -> URLRequest {
    let encoder = JSONEncoder()
    encoder.keyEncodingStrategy = .convertToSnakeCase
    encoder.outputFormatting = .sortedKeys
    var request = urlRequest(path)
    request.httpMethod = method
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try encoder.encode(body)
    return request
  }

  static let retryDelays: [Duration] = [.milliseconds(400), .milliseconds(1200)]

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
