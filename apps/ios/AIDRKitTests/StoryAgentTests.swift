import AIDRKit
import Foundation
import Testing

private final class FakeAgent: StoryAgentRemote, @unchecked Sendable {
  private let lock = NSLock()
  private var statusResults: [Result<StoryAgentStatus, StoryAgentError>]
  private var askResult: Result<StoryAgentAnswer, StoryAgentError>
  private var stored: [StoryAgentMessage]
  private var _asked: [String] = []
  private var _statusCalls = 0
  private var _deleted: [StoryAgentDeletion] = []
  private var deleteFails = false

  init(
    status: [Result<StoryAgentStatus, StoryAgentError>] = [.success(FakeAgent.on())],
    ask: Result<StoryAgentAnswer, StoryAgentError> = .failure(.failed), stored: [StoryAgentMessage] = []
  ) {
    statusResults = status
    askResult = ask
    self.stored = stored
  }

  static func on(consent: Int = StoryAgentConsent.version, enabled: Bool = true, remaining: Int = 10) -> StoryAgentStatus {
    StoryAgentStatus(enabled: enabled, consentVersion: consent, limit: 10, remaining: remaining)
  }

  var asked: [String] { lock.withLock { _asked } }
  var statusCalls: Int { lock.withLock { _statusCalls } }
  var deleted: [StoryAgentDeletion] { lock.withLock { _deleted } }
  func setStored(_ messages: [StoryAgentMessage]) { lock.withLock { stored = messages } }
  func setAsk(_ result: Result<StoryAgentAnswer, StoryAgentError>) { lock.withLock { askResult = result } }
  func failDeletes() { lock.withLock { deleteFails = true } }

  func status() async throws -> StoryAgentStatus {
    try lock.withLock {
      _statusCalls += 1
      return statusResults.count > 1 ? statusResults.removeFirst() : statusResults[0]
    }.get()
  }

  func ask(story: String, question: String, lang: Lang) async throws -> StoryAgentAnswer {
    try lock.withLock {
      _asked.append(question)
      return askResult
    }.get()
  }

  func messages(story: String) async throws -> [StoryAgentMessage] { lock.withLock { stored } }

  func overview() async throws -> StoryAgentOverview {
    lock.withLock { StoryAgentOverview(interests: _deleted.contains(.everything) ? [] : ["models"]) }
  }

  func delete(_ target: StoryAgentDeletion) async throws {
    try lock.withLock {
      if deleteFails { throw StoryAgentError.failed }
      _deleted.append(target)
    }
  }
}

/// Holds each status, overview and delete until the test lets it go, in any order.
private actor HeldAgent: StoryAgentRemote {
  private var statuses: [StoryAgentStatus]
  private var overviews: [StoryAgentOverview]
  private var waiting: [CheckedContinuation<Void, Never>?] = []

  init(statuses: [StoryAgentStatus] = [], overviews: [StoryAgentOverview] = []) {
    self.statuses = statuses
    self.overviews = overviews
  }

  private func hold() async {
    await withCheckedContinuation { waiting.append($0) }
  }

  /// Waits until this many calls have arrived.
  func arrived(_ count: Int) async {
    while waiting.count < count { try? await Task.sleep(for: .milliseconds(5)) }
  }

  func release(_ call: Int) {
    waiting[call]?.resume()
    waiting[call] = nil
  }

  func status() async throws -> StoryAgentStatus {
    let answer = statuses.removeFirst()
    await hold()
    return answer
  }

  func overview() async throws -> StoryAgentOverview {
    let answer = overviews.removeFirst()
    await hold()
    return answer
  }

  func delete(_ target: StoryAgentDeletion) async throws { await hold() }
  func messages(story: String) async throws -> [StoryAgentMessage] { turn }
  func ask(story: String, question: String, lang: Lang) async throws -> StoryAgentAnswer { throw StoryAgentError.failed }
}

@MainActor
private final class SleepLog {
  var times: [Duration] = []
}

private let story = String(repeating: "a", count: 64)
private let turn = [
  StoryAgentMessage(id: 1, role: "reader", text: "What?"),
  StoryAgentMessage(id: 2, role: "agent", text: "This [1]."),
]

struct StoryAgentClientTests {
  private static let token = ["session", "token"].joined(separator: "-")

  private func client(_ server: StubServer, token: String? = StoryAgentClientTests.token) -> StoryAgentClient {
    StoryAgentClient(api: server.client(), token: { token })
  }

  private func body(_ request: URLRequest) throws -> [String: Any] {
    var data = request.httpBody ?? Data()
    if let stream = request.httpBodyStream {
      stream.open()
      defer { stream.close() }
      var buffer = [UInt8](repeating: 0, count: 4096)
      while case let count = stream.read(&buffer, maxLength: buffer.count), count > 0 {
        data.append(buffer, count: count)
      }
    }
    return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
  }

  @Test func theStatusIsReadWithTheSession() async throws {
    let json = #"{"enabled":true,"consent_version":1,"web_search":false,"question_max_chars":500,"limit":10,"remaining":7}"#
    let server = StubServer { _ in Reply(body: Data(json.utf8)) }
    let status = try await client(server).status()
    #expect(status == StoryAgentStatus(enabled: true, consentVersion: 1, limit: 10, remaining: 7))
    let request = try #require(server.requests.first)
    #expect(request.url?.path == "/api/me/agent")
    #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer \(Self.token)")
    #expect(request.value(forHTTPHeaderField: SeenMarker.headerName) == nil)
  }

  @Test func aQuestionSendsOnlyWhatTheConsentScreenNames() async throws {
    let json = """
      {"messages":[{"id":1,"role":"reader","text":"What?","sources":[],"created_at":5},
      {"id":2,"role":"agent","text":"This [2].","sources":[{"n":2,"kind":"web","title":"W","url":"https://w.example/1"}],"created_at":5}],
      "remaining":9}
      """
    let server = StubServer { _ in Reply(body: Data(json.utf8)) }
    let answer = try await client(server).ask(story: story, question: "What?", lang: .vi)
    #expect(answer.remaining == 9)
    #expect(answer.messages.last?.sources.first?.link?.host() == "w.example")
    let request = try #require(server.requests.first)
    #expect(request.httpMethod == "POST")
    let sent = try body(request)
    #expect(Set(sent.keys) == ["story_id", "question", "lang", "consent"])
    #expect(sent["story_id"] as? String == story)
    #expect(sent["question"] as? String == "What?")
    #expect(sent["lang"] as? String == "vi")
    #expect(sent["consent"] as? Int == StoryAgentConsent.version)
  }

  @Test func aFailedQuestionIsNeverSentTwice() async throws {
    let server = StubServer { _ in Reply(status: 502, body: Data(#"{"error":"failed","remaining":3}"#.utf8)) }
    await #expect(throws: StoryAgentError.failed) {
      try await client(server).ask(story: story, question: "What?", lang: .en)
    }
    #expect(server.requests.count == 1)
  }

  private static let refusals: [(Int, String, StoryAgentError)] = [
    (429, "reader_limit", .readerLimit), (429, "daily_limit", .dailyLimit),
    (409, "busy", .busy), (429, "rate_limited", .busy), (403, "disabled", .disabled),
    (404, "not_found", .storyGone), (410, "account_deleted", .signedOut), (401, "sign_in_required", .signedOut),
    (500, "x", .failed),
  ]

  @Test(arguments: StoryAgentClientTests.refusals)
  func eachRefusalHasItsOwnMeaning(status: Int, code: String, expected: StoryAgentError) async throws {
    let server = StubServer { _ in Reply(status: status, body: Data(#"{"error":"\#(code)"}"#.utf8)) }
    await #expect(throws: expected) { try await client(server).status() }
  }

  @Test func withoutASessionNothingIsSent() async throws {
    let server = StubServer { _ in Reply() }
    await #expect(throws: StoryAgentError.signedOut) { try await client(server, token: nil).status() }
    #expect(server.requests.isEmpty)
  }

  @Test func aDeletionNamesExactlyOneTarget() async throws {
    let server = StubServer { _ in Reply(body: Data(#"{"deleted":true}"#.utf8)) }
    let client = client(server)
    try await client.delete(.everything)
    try await client.delete(.story(story))
    try await client.delete(.note(4))
    #expect(server.requests.map { $0.url?.query() } == ["all=1", "story=\(story)", "note=4"])
    #expect(server.requests.allSatisfy { $0.httpMethod == "DELETE" && $0.url?.path == "/api/me/agent/history" })
  }

  @Test func theOverviewDecodes() async throws {
    let json = """
      {"stories":[{"id":"\(story)","title":"T","title_vi":"V","messages":2,"updated_at":1}],
      "notes":[{"id":3,"text":"n","created_at":1}],"interests":["models"]}
      """
    let server = StubServer { _ in Reply(body: Data(json.utf8)) }
    let overview = try await client(server).overview()
    #expect(overview.stories.first?.name(.vi) == "V")
    #expect(overview.stories.first?.name(.en) == "T")
    #expect(overview.notes.map(\.text) == ["n"])
    #expect(!overview.isEmpty)
  }

  @Test func aReplyFromTheNetworkInBetweenIsNotAFinalNo() async throws {
    let server = StubServer { _ in Reply(status: 504, body: Data("<html>".utf8)) }
    await #expect(throws: StoryAgentError.interrupted) {
      try await client(server).ask(story: story, question: "What?", lang: .en)
    }
    #expect(server.requests.count == 1)
  }

  @Test(arguments: ["https://w.example/1", "HTTP://w.example/a?b=c"])
  func aWebAddressOpens(url: String) {
    #expect(StoryAgentSource(n: 1, kind: "web", title: "t", url: url).link == URL(string: url))
  }

  @Test(arguments: ["javascript:alert(1)", "file:///etc/passwd", "aidr://today", "not a url", ""])
  func onlyAWebAddressOpens(url: String) {
    #expect(StoryAgentSource(n: 1, kind: "web", title: "t", url: url).link == nil)
  }
}

struct StoryAgentConsentTests {
  @Test func consentBelongsToOneAccountAndCanBeWithdrawn() {
    let defaults = UserDefaults(suiteName: "agent-" + UUID().uuidString)!
    #expect(!StoryAgentConsent.given(by: "user_a", defaults))
    StoryAgentConsent.give(by: "user_a", defaults)
    #expect(StoryAgentConsent.given(by: "user_a", defaults))
    #expect(!StoryAgentConsent.given(by: "user_b", defaults))
    StoryAgentConsent.withdraw(defaults)
    #expect(!StoryAgentConsent.given(by: "user_a", defaults))
  }

  @Test func consentToAnOlderTextIsNotEnough() {
    let defaults = UserDefaults(suiteName: "agent-" + UUID().uuidString)!
    defaults.set("0:user_a", forKey: StoryAgentConsent.key)
    #expect(!StoryAgentConsent.given(by: "user_a", defaults))
  }
}

@MainActor
struct StoryAgentAvailabilityTests {
  @Test func nothingIsOfferedOrAskedWhileSignedOut() async {
    let remote = FakeAgent()
    let availability = StoryAgentAvailability(remote: remote)
    await availability.check(nil)
    #expect(!availability.isOffered(to: nil))
    #expect(remote.statusCalls == 0)
  }

  @Test func itIsOfferedOnlyWhenTheServerSaysSo() async {
    for (status, offered) in [
      (FakeAgent.on(), true), (FakeAgent.on(enabled: false), false), (FakeAgent.on(consent: 2), false),
    ] {
      let availability = StoryAgentAvailability(remote: FakeAgent(status: [.success(status)]))
      #expect(!availability.isOffered(to: "user_a"))
      await availability.check("user_a")
      #expect(availability.isOffered(to: "user_a") == offered)
      #expect(!availability.isOffered(to: "user_b"))
    }
  }

  @Test func anAnswerIsKeptForTenMinutesAndAFailureIsNot() async {
    let remote = FakeAgent(status: [.failure(.failed), .success(FakeAgent.on())])
    let clock = TestClock(0)
    let availability = StoryAgentAvailability(
      remote: remote, now: { Date(timeIntervalSince1970: Double(clock.ms) / 1000) })
    await availability.check("user_a")
    #expect(!availability.isOffered(to: "user_a"))
    await availability.check("user_a")
    #expect(availability.isOffered(to: "user_a"))
    await availability.check("user_a")
    #expect(remote.statusCalls == 2)
    clock.ms = 601_000
    await availability.check("user_a")
    #expect(remote.statusCalls == 3)
  }

  @Test func aCancelledStoryDoesNotCancelTheCheckTheNextOneWaitsFor() async {
    let remote = FakeAgent()
    let availability = StoryAgentAvailability(remote: remote)
    let left = Task { await availability.check("user_a") }
    left.cancel()
    await availability.check("user_a")
    await left.value
    #expect(availability.isOffered(to: "user_a"))
    #expect(remote.statusCalls == 1)
  }

  @Test func anotherAccountStartsOver() async {
    let remote = FakeAgent()
    let availability = StoryAgentAvailability(remote: remote)
    await availability.check("user_a")
    await availability.check("user_b")
    #expect(!availability.isOffered(to: "user_a"))
    #expect(availability.isOffered(to: "user_b"))
    #expect(remote.statusCalls == 2)
  }

  @Test(.timeLimit(.minutes(1)))
  func anOldAnswerForTheSameAccountIsIgnored() async {
    let remote = HeldAgent(statuses: [FakeAgent.on(), FakeAgent.on(), FakeAgent.on(enabled: false)])
    let availability = StoryAgentAvailability(remote: remote)
    let first = Task { await availability.check("user_a") }
    await remote.arrived(1)
    let other = Task { await availability.check("user_b") }
    await remote.arrived(2)
    let second = Task { await availability.check("user_a") }
    await remote.arrived(3)
    await remote.release(2)
    await second.value
    #expect(!availability.isOffered(to: "user_a"))
    await remote.release(0)
    await remote.release(1)
    await first.value
    await other.value
    #expect(!availability.isOffered(to: "user_a"), "the newest answer said it is off")
  }
}

@MainActor
struct StoryAgentChatTests {
  private func chat(_ remote: FakeAgent) async -> StoryAgentChat {
    let chat = StoryAgentChat(storyID: story, remote: remote)
    await chat.load()
    return chat
  }

  @Test func theHistoryAndTheDaysCountLoadFirst() async {
    let chat = await chat(FakeAgent(status: [.success(FakeAgent.on(remaining: 4))], stored: turn))
    #expect(chat.phase == .ready)
    #expect(chat.messages == turn)
    #expect(chat.remaining == 4)
    #expect(chat.limit == 10)
  }

  @Test func anAnswerJoinsTheChat() async {
    let remote = FakeAgent(ask: .success(StoryAgentAnswer(messages: turn, remaining: 9)))
    let chat = await chat(remote)
    chat.draft = "  What? \n"
    let answer = await chat.send(lang: .en)
    #expect(answer == turn[1])
    #expect(remote.asked == ["What?"])
    #expect(chat.messages == turn)
    #expect(chat.remaining == 9)
    #expect(chat.draft.isEmpty)
    #expect(chat.pending == nil)
    #expect(chat.phase == .ready)
  }

  @Test func aFailureGivesTheQuestionBack() async {
    let chat = await chat(FakeAgent(ask: .failure(.dailyLimit)))
    chat.draft = "What?"
    #expect(await chat.send(lang: .en) == nil)
    #expect(chat.draft == "What?")
    #expect(chat.error == .dailyLimit)
    #expect(chat.messages.isEmpty)
  }

  @Test func theDailyLimitStopsTheNextQuestion() async {
    let remote = FakeAgent(ask: .failure(.readerLimit))
    let chat = await chat(remote)
    chat.draft = "What?"
    await chat.send(lang: .en)
    #expect(chat.remaining == 0)
    #expect(!chat.canSend)
    await chat.send(lang: .en)
    #expect(remote.asked.count == 1)
  }

  @Test func anAnswerStoredBeforeTheConnectionDroppedIsShown() async {
    let remote = FakeAgent(ask: .failure(.interrupted))
    let chat = await chat(remote)
    chat.draft = "What?"
    remote.setStored(turn)
    #expect(await chat.send(lang: .en) == turn[1])
    #expect(chat.error == nil)
    #expect(chat.remaining == 9)
    // The next time nothing new is stored, so it is an error.
    chat.draft = "Again?"
    #expect(await chat.send(lang: .en) == nil)
    #expect(chat.error == .interrupted)
  }

  @Test func anotherDevicesAnswerIsNotTakenForThisOne() async {
    let remote = FakeAgent(ask: .failure(.interrupted))
    let chat = await chat(remote)
    chat.draft = "Mine?"
    remote.setStored(turn)
    #expect(await chat.send(lang: .en) == nil)
    #expect(chat.draft == "Mine?")
    #expect(chat.messages.isEmpty)
  }

  @Test func theCountComesBackAfterTheReset() async {
    let remote = FakeAgent(
      status: [.success(FakeAgent.on(remaining: 1)), .success(FakeAgent.on())], ask: .failure(.readerLimit))
    let chat = await chat(remote)
    chat.draft = "What?"
    await chat.send(lang: .en)
    #expect(!chat.canSend)
    await chat.refreshLimit()
    #expect(chat.remaining == 10)
    #expect(chat.error == nil)
    #expect(chat.canSend)
  }

  @Test func everyonesLimitStopsQuestionsUntilTheCountIsReadAgain() async {
    let remote = FakeAgent(ask: .failure(.dailyLimit))
    let chat = await chat(remote)
    chat.draft = "What?"
    await chat.send(lang: .en)
    #expect(chat.remaining == 10)
    #expect(!chat.canSend)
    await chat.send(lang: .en)
    #expect(remote.asked.count == 1)
    await chat.refreshLimit()
    #expect(chat.error == nil)
    #expect(chat.canSend)
  }

  @Test func aChatLeftOpenReadsTheCountAfterTheReset() async {
    let remote = FakeAgent(status: [
      .success(FakeAgent.on(remaining: 0)), .failure(.failed), .success(FakeAgent.on(remaining: 10)),
    ])
    let chat = await chat(remote)
    #expect(chat.remaining == 0)
    // 23:59:00 UTC. The first read after the reset fails and is made again a minute later.
    let late = Date(timeIntervalSince1970: 1_797_983_940)
    let slept = SleepLog()
    await chat.followResets(
      now: { late },
      sleep: { time in
        if slept.times.count == 2 { throw CancellationError() }
        slept.times.append(time)
      })
    #expect(slept.times == [.seconds(65), .seconds(60)])
    #expect(chat.remaining == 10)
    #expect(remote.statusCalls == 3)
  }

  @Test(.timeLimit(.minutes(1)))
  func nothingCanBeSentWhileTheChatIsBeingDeleted() async {
    let remote = HeldAgent(statuses: [FakeAgent.on()])
    let chat = StoryAgentChat(storyID: story, remote: remote)
    let loading = Task { await chat.load() }
    await remote.arrived(1)
    await remote.release(0)
    await loading.value
    chat.draft = "What?"
    #expect(chat.canSend)
    let deleting = Task { await chat.deleteChat() }
    await remote.arrived(2)
    #expect(!chat.canSend)
    await remote.release(1)
    await deleting.value
    #expect(chat.messages.isEmpty)
    #expect(chat.canSend)
  }

  @Test(.timeLimit(.minutes(1)))
  func aLoadFromBeforeADeletionDoesNotBringTheDataBack() async {
    let remote = HeldAgent(overviews: [StoryAgentOverview(interests: ["models"]), StoryAgentOverview()])
    let data = StoryAgentData(remote: remote)
    let loading = Task { await data.load() }
    await remote.arrived(1)
    let deleting = Task { await data.delete(.everything) }
    await remote.arrived(2)
    await remote.release(1)
    await remote.arrived(3)
    await remote.release(2)
    #expect(await deleting.value)
    await remote.release(0)
    await loading.value
    #expect(data.overview?.isEmpty == true)
  }

  @Test func aQuestionHasToFit() async {
    let chat = await chat(FakeAgent())
    chat.draft = "   "
    #expect(!chat.canSend)
    chat.draft = String(repeating: "x", count: 500)
    #expect(chat.canSend)
    chat.draft = String(repeating: "x", count: 499) + "🙂"
    #expect(chat.overBy == 1)
    #expect(!chat.canSend)
  }

  @Test func deletingTheChatEmptiesItOnlyWhenTheServerDid() async {
    let remote = FakeAgent(stored: turn)
    let chat = await chat(remote)
    remote.failDeletes()
    await chat.deleteChat()
    #expect(chat.messages == turn)
    #expect(chat.error == .failed)

    let working = FakeAgent(stored: turn)
    let other = await self.chat(working)
    await other.deleteChat()
    #expect(other.messages.isEmpty)
    #expect(working.deleted == [.story(story)])
  }

  @Test func theLimitStartsAgainAtMidnightUTC() {
    let noon = Date(timeIntervalSince1970: 1_797_940_800)
    let reset = StoryAgentChat.nextReset(after: noon)
    #expect(reset > noon)
    #expect(reset.timeIntervalSince1970.truncatingRemainder(dividingBy: 86_400) == 0)
    #expect(reset.timeIntervalSince(noon) <= 86_400)
  }

  @Test func deletingEverythingReloadsWhatIsLeft() async {
    let remote = FakeAgent()
    let data = StoryAgentData(remote: remote)
    await data.load()
    #expect(data.overview?.interests == ["models"])
    #expect(await data.delete(.everything))
    #expect(data.overview?.isEmpty == true)
    remote.failDeletes()
    #expect(await data.delete(.note(1)) == false)
    #expect(data.failed)
  }
}
