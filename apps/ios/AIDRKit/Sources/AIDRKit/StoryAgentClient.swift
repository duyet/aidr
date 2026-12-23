import Foundation

/// "Ask about this story": what aidr.today says about it for this account.
public struct StoryAgentStatus: Decodable, Sendable, Equatable {
  public let enabled: Bool
  /// The consent text the server expects. An app that knows another version
  /// cannot show the right one, so it offers nothing.
  public let consentVersion: Int
  public let limit: Int
  public let remaining: Int

  public init(enabled: Bool, consentVersion: Int, limit: Int, remaining: Int) {
    self.enabled = enabled
    self.consentVersion = consentVersion
    self.limit = limit
    self.remaining = remaining
  }

  public var canAsk: Bool { enabled && consentVersion == StoryAgentConsent.version }
}

public struct StoryAgentSource: Decodable, Sendable, Equatable, Identifiable {
  public let n: Int
  public let kind: String
  public let title: String
  public let url: String

  public init(n: Int, kind: String, title: String, url: String) {
    self.n = n
    self.kind = kind
    self.title = title
    self.url = url
  }

  public var id: Int { n }

  /// Only a web address opens. Anything else shows as plain text.
  public var link: URL? {
    guard let url = URL(string: url), let scheme = url.scheme?.lowercased(),
      scheme == "https" || scheme == "http", url.host() != nil
    else { return nil }
    return url
  }
}

public struct StoryAgentMessage: Decodable, Sendable, Equatable, Identifiable {
  public let id: Int
  public let role: String
  public let text: String
  public let sources: [StoryAgentSource]
  public let createdAt: Int

  public init(id: Int, role: String, text: String, sources: [StoryAgentSource] = [], createdAt: Int = 0) {
    self.id = id
    self.role = role
    self.text = text
    self.sources = sources
    self.createdAt = createdAt
  }

  public var isReader: Bool { role == "reader" }
}

public struct StoryAgentNote: Decodable, Sendable, Equatable, Identifiable {
  public let id: Int
  public let text: String
}

public struct StoryAgentStory: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let title: String
  public let titleVi: String?
  public let messages: Int

  public func name(_ lang: Lang) -> String {
    lang == .vi ? titleVi ?? title : title
  }
}

/// Everything the server keeps for the account, for the Settings screen.
public struct StoryAgentOverview: Decodable, Sendable, Equatable {
  public let stories: [StoryAgentStory]
  public let notes: [StoryAgentNote]
  public let interests: [String]

  public init(stories: [StoryAgentStory] = [], notes: [StoryAgentNote] = [], interests: [String] = []) {
    self.stories = stories
    self.notes = notes
    self.interests = interests
  }

  public var isEmpty: Bool { stories.isEmpty && notes.isEmpty && interests.isEmpty }
}

public struct StoryAgentAnswer: Decodable, Sendable, Equatable {
  public let messages: [StoryAgentMessage]
  public let remaining: Int

  public init(messages: [StoryAgentMessage], remaining: Int) {
    self.messages = messages
    self.remaining = remaining
  }
}

public enum StoryAgentError: Error, Sendable, Equatable {
  case signedOut
  /// This reader's questions for the day are used up.
  case readerLimit
  /// Everyone's questions for the day are used up.
  case dailyLimit
  case busy
  case disabled
  case storyGone
  /// The request may have reached the server: the answer can still arrive.
  case interrupted
  case failed

  init(code: String?, status: Int) {
    switch code {
    case "reader_limit": self = .readerLimit
    case "daily_limit": self = .dailyLimit
    case "busy", "rate_limited": self = .busy
    case "disabled", "consent_required": self = .disabled
    case "not_found": self = .storyGone
    case "account_deleted": self = .signedOut
    // A 5xx without our own code came from the network in between, so the
    // question may have been answered.
    case nil where status >= 500: self = .interrupted
    default: self = status == 401 ? .signedOut : .failed
    }
  }
}

public enum StoryAgentDeletion: Sendable, Equatable {
  case everything
  case story(String)
  case note(Int)

  var query: URLQueryItem {
    switch self {
    case .everything: URLQueryItem(name: "all", value: "1")
    case .story(let id): URLQueryItem(name: "story", value: id)
    case .note(let id): URLQueryItem(name: "note", value: String(id))
    }
  }
}

public protocol StoryAgentRemote: Sendable {
  func status() async throws -> StoryAgentStatus
  func ask(story: String, question: String, lang: Lang) async throws -> StoryAgentAnswer
  func messages(story: String) async throws -> [StoryAgentMessage]
  func overview() async throws -> StoryAgentOverview
  func delete(_ target: StoryAgentDeletion) async throws
}

public struct StoryAgentClient: StoryAgentRemote {
  public typealias TokenSource = @Sendable @MainActor () async throws -> String?

  let api: APIClient
  let token: TokenSource

  public init(api: APIClient, token: @escaping TokenSource) {
    self.api = api
    self.token = token
  }

  public static func live(token: @escaping TokenSource) -> StoryAgentClient {
    StoryAgentClient(api: APIClient(offline: DebugHooks.offline(), seen: nil), token: token)
  }

  static let path = "api/me/agent"
  static let historyPath = "api/me/agent/history"
  /// The server gives up after 75 seconds.
  static let askTimeout: TimeInterval = 90

  public func status() async throws -> StoryAgentStatus {
    try decode(StoryAgentStatus.self, await perform(makeRequest("GET", Self.path)))
  }

  public func ask(story: String, question: String, lang: Lang) async throws -> StoryAgentAnswer {
    struct Body: Encodable {
      let story_id: String
      let question: String
      let lang: String
      let consent: Int
    }
    var request = try await makeRequest("POST", Self.path)
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.timeoutInterval = Self.askTimeout
    request.httpBody = try JSONEncoder().encode(
      Body(story_id: story, question: question, lang: lang.rawValue, consent: StoryAgentConsent.version))
    return try decode(StoryAgentAnswer.self, await perform(request))
  }

  public func messages(story: String) async throws -> [StoryAgentMessage] {
    struct Chat: Decodable { let messages: [StoryAgentMessage] }
    let query = [URLQueryItem(name: "story", value: story)]
    return try decode(Chat.self, await perform(makeRequest("GET", Self.historyPath, query: query))).messages
  }

  public func overview() async throws -> StoryAgentOverview {
    try decode(StoryAgentOverview.self, await perform(makeRequest("GET", Self.historyPath)))
  }

  public func delete(_ target: StoryAgentDeletion) async throws {
    _ = try await perform(makeRequest("DELETE", Self.historyPath, query: [target.query]))
  }

  private func makeRequest(_ method: String, _ path: String, query: [URLQueryItem] = []) async throws -> URLRequest {
    if api.offline { throw StoryAgentError.failed }
    guard let token = try? await token(), !token.isEmpty else { throw StoryAgentError.signedOut }
    var request = api.urlRequest(path, query: query)
    request.httpMethod = method
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return request
  }

  /// One attempt, never `APIClient.send`: its retries would ask, and count, twice.
  private func perform(_ request: URLRequest) async throws -> Data {
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await api.session.data(for: request)
    } catch is CancellationError {
      throw CancellationError()
    } catch let error as URLError {
      switch error.code {
      case .cancelled: throw CancellationError()
      case .timedOut, .networkConnectionLost: throw StoryAgentError.interrupted
      default: throw StoryAgentError.failed
      }
    }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      struct Refusal: Decodable { let error: String? }
      let code = try? JSONDecoder().decode(Refusal.self, from: data).error
      throw StoryAgentError(code: code, status: status)
    }
    return data
  }

  private func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
    do { return try APIClient.decode(type, from: data) } catch { throw StoryAgentError.failed }
  }
}
