import Foundation
import Observation

/// The reader's agreement to send questions to the AI services named on the
/// consent screen (App Review guideline 5.1.2(i)). Kept per account on this
/// iPhone, so another account on it is asked again.
public enum StoryAgentConsent {
  /// Matches `AGENT_CONSENT_VERSION` on the server. Raise both when the
  /// consent screen names new data or a new company.
  public static let version = 1
  public static let key = "aidr.agent.consent"

  static func value(_ user: String) -> String { "\(version):\(user)" }

  public static func given(by user: String, _ defaults: UserDefaults = .standard) -> Bool {
    defaults.string(forKey: key) == value(user)
  }

  public static func give(by user: String, _ defaults: UserDefaults = .standard) {
    defaults.set(value(user), forKey: key)
  }

  public static func withdraw(_ defaults: UserDefaults = .standard) {
    defaults.removeObject(forKey: key)
  }
}

/// Whether to offer the feature. Asks the server once per account, then again
/// after ten minutes, and offers nothing until it has said yes.
@MainActor
@Observable
public final class StoryAgentAvailability {
  static let freshFor: TimeInterval = 600

  @ObservationIgnored private let remote: any StoryAgentRemote
  @ObservationIgnored private let now: () -> Date
  @ObservationIgnored private var checkedAt: Date?
  @ObservationIgnored private var checking = false
  private var user: String?
  private var status: StoryAgentStatus?

  public init(remote: any StoryAgentRemote, now: @escaping () -> Date = { Date() }) {
    self.remote = remote
    self.now = now
  }

  public func isOffered(to user: String?) -> Bool {
    guard let user, user == self.user else { return false }
    return status?.canAsk ?? false
  }

  public func check(_ user: String?) async {
    if user != self.user {
      self.user = user
      status = nil
      checkedAt = nil
      checking = false
    }
    guard let user, !checking else { return }
    if let checkedAt, now().timeIntervalSince(checkedAt) < Self.freshFor { return }
    checking = true
    let answer = try? await remote.status()
    guard user == self.user else { return }
    checking = false
    // A failed check is not remembered, so the next story asks again.
    guard let answer else { return }
    status = answer
    checkedAt = now()
  }
}

/// One story's chat.
@MainActor
@Observable
public final class StoryAgentChat {
  public static let questionLimit = 500

  public enum Phase: Equatable, Sendable {
    case loading, ready, asking
  }

  public private(set) var phase: Phase = .loading
  public private(set) var messages: [StoryAgentMessage] = []
  /// The question on its way, shown under the chat until the answer is here.
  public private(set) var pending: String?
  public private(set) var remaining: Int?
  public private(set) var limit: Int?
  public private(set) var error: StoryAgentError?
  public var draft = ""

  @ObservationIgnored private let remote: any StoryAgentRemote
  public let storyID: String

  public init(storyID: String, remote: any StoryAgentRemote) {
    self.storyID = storyID
    self.remote = remote
  }

  public var question: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }

  /// The server counts UTF-16 units, as JavaScript does.
  public var overBy: Int { max(0, question.utf16.count - Self.questionLimit) }

  public var canSend: Bool {
    phase == .ready && !question.isEmpty && overBy == 0 && remaining != 0
  }

  public func load() async {
    guard phase == .loading else { return }
    let (remote, story) = (remote, storyID)
    async let history = try? remote.messages(story: story)
    async let status = try? remote.status()
    let (loaded, known) = await (history, status)
    guard phase == .loading else { return }
    if let loaded { messages = loaded } else { error = .failed }
    if let known {
      remaining = known.remaining
      limit = known.limit
    }
    phase = .ready
  }

  /// Returns the new answer, for VoiceOver.
  @discardableResult
  public func send(lang: Lang) async -> StoryAgentMessage? {
    guard canSend else { return nil }
    let asked = question
    let lastSeen = messages.last?.id ?? 0
    phase = .asking
    pending = asked
    draft = ""
    error = nil
    defer {
      pending = nil
      phase = .ready
    }
    do {
      let answer = try await remote.ask(story: storyID, question: asked, lang: lang)
      messages += answer.messages
      remaining = answer.remaining
      return answer.messages.last { !$0.isReader }
    } catch {
      let failure = error as? StoryAgentError ?? .failed
      // The connection dropped, not the answer: it may be stored already.
      if failure == .interrupted, let stored = try? await remote.messages(story: storyID),
        let answer = stored.last, !answer.isReader, answer.id > lastSeen
      {
        messages = stored
        remaining = remaining.map { max(0, $0 - 1) }
        return answer
      }
      self.error = failure
      if failure == .readerLimit { remaining = 0 }
      // Keep what the reader typed, unless they are typing something new.
      if draft.isEmpty { draft = asked }
      return nil
    }
  }

  public func deleteChat() async {
    guard phase == .ready else { return }
    do {
      try await remote.delete(.story(storyID))
      messages = []
      error = nil
    } catch {
      self.error = error as? StoryAgentError ?? .failed
    }
  }

  /// Limits start again at 00:00 UTC.
  public static func nextReset(after date: Date) -> Date {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    return calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: date)) ?? date
  }
}

/// What the server keeps, on the Settings screen.
@MainActor
@Observable
public final class StoryAgentData {
  public private(set) var overview: StoryAgentOverview?
  public private(set) var failed = false

  @ObservationIgnored private let remote: any StoryAgentRemote

  public init(remote: any StoryAgentRemote) {
    self.remote = remote
  }

  public func load() async {
    do {
      overview = try await remote.overview()
      failed = false
    } catch is CancellationError {
    } catch {
      failed = true
    }
  }

  @discardableResult
  public func delete(_ target: StoryAgentDeletion) async -> Bool {
    do {
      try await remote.delete(target)
    } catch {
      failed = true
      return false
    }
    await load()
    return true
  }
}
