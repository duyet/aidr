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
  /// Its own task, so leaving a story does not cancel the check the next one
  /// waits for.
  @ObservationIgnored private var inFlight: Task<StoryAgentStatus?, Never>?
  @ObservationIgnored private var round = 0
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
      inFlight = nil
      round += 1
    }
    guard user != nil else { return }
    if let checkedAt, now().timeIntervalSince(checkedAt) < Self.freshFor { return }
    let started = round
    let task = inFlight ?? Task { [remote] in try? await remote.status() }
    inFlight = task
    let answer = await task.value
    // The account changed meanwhile, or another caller already took this answer.
    guard started == round, inFlight == task else { return }
    inFlight = nil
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
    case loading, ready, asking, deleting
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

  /// False once a limit is reached, the reader's own or everyone's: the server
  /// would refuse every question until the day's reset.
  public var isOpen: Bool { phase == .ready && remaining != 0 && error != .dailyLimit }

  public var canSend: Bool { isOpen && !question.isEmpty && overBy == 0 }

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

  /// The day's count again, for a chat left open past the reset. False when it
  /// could not be read now.
  @discardableResult
  public func refreshLimit() async -> Bool {
    guard phase == .ready, let known = try? await remote.status(), phase == .ready else { return false }
    remaining = known.remaining
    limit = known.limit
    if known.remaining > 0, error == .readerLimit { error = nil }
    // The status does not say whether everyone's limit still holds, so the
    // reader gets one more try.
    if error == .dailyLimit { error = nil }
    return true
  }

  /// Reads the count again after each reset while the chat stays on screen.
  /// Runs until its task is cancelled.
  public func followResets(
    now: @MainActor () -> Date = { Date() },
    sleep: @MainActor (Duration) async throws -> Void = { try await Task.sleep(for: $0) }
  ) async {
    do {
      while true {
        let date = now()
        // A few seconds late, so a fast clock on this iPhone is not early.
        try await sleep(.seconds(Self.nextReset(after: date).timeIntervalSince(date) + 5))
        while !(await refreshLimit()) { try await sleep(.seconds(60)) }
      }
    } catch {
      // Cancelled: the chat closed.
    }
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
        let at = stored.lastIndex(where: { $0.isReader && $0.text == asked && $0.id > lastSeen }),
        let answer = stored[at...].dropFirst().first, !answer.isReader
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
    phase = .deleting
    defer { phase = .ready }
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

  /// The newest load wins: one that began before a deletion must not bring
  /// the deleted rows back.
  @ObservationIgnored private var round = 0

  public init(remote: any StoryAgentRemote) {
    self.remote = remote
  }

  public func load() async {
    round += 1
    let started = round
    let loaded = try? await remote.overview()
    guard started == round, !Task.isCancelled else { return }
    failed = loaded == nil
    if let loaded { overview = loaded }
  }

  @discardableResult
  public func delete(_ target: StoryAgentDeletion) async -> Bool {
    round += 1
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
