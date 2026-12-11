import AIDRKit
import Foundation
import Testing

/// The account's copy on a fake server: one row per account, with the
/// server's revision check, so two phones can race as they would for real.
actor FakePrefsServer: PrefsRemote {
  private var rows: [String: RemotePrefs] = [:]
  private var revision = 0
  private(set) var account = "user_a"
  private(set) var writes = 0
  private(set) var conflicts = 0
  private(set) var requests = 0
  private var offline = false

  func use(_ account: String) { self.account = account }
  func setOffline(_ on: Bool) { offline = on }
  func row(_ account: String? = nil) -> PrefsDocument? { rows[account ?? self.account]?.doc }

  func seed(_ doc: PrefsDocument, for account: String) {
    revision += 1
    rows[account] = RemotePrefs(doc: doc, etag: "\"\(revision)\"")
  }

  func fetch() async throws -> RemotePrefs? {
    requests += 1
    if offline { throw URLError(.notConnectedToInternet) }
    return rows[account]
  }

  func store(_ doc: PrefsDocument, ifMatch etag: String?) async throws -> PrefsStoreOutcome {
    requests += 1
    if offline { throw URLError(.notConnectedToInternet) }
    guard etag == rows[account]?.etag else {
      conflicts += 1
      return .conflict(rows[account])
    }
    writes += 1
    revision += 1
    let stored = RemotePrefs(doc: doc, etag: "\"\(revision)\"")
    rows[account] = stored
    return .stored(stored)
  }
}

@MainActor
final class TestClock {
  var ms: Int64
  init(_ ms: Int64) { self.ms = ms }
}

/// One iPhone: its own UserDefaults, prefs store, clock and sync engine.
@MainActor
struct Phone {
  let defaults: UserDefaults
  let store: ReaderPrefsStore
  let engine: PrefsSyncEngine
  let clock: TestClock
  let notifyChanges: TestClock

  /// `before` runs before the engine exists: choices made by a build without sync.
  init(
    _ server: FakePrefsServer, at start: Int64 = 10_000, debounce: Duration = .seconds(3600),
    before: (ReaderPrefsStore, UserDefaults) -> Void = { _, _ in }
  ) {
    let defaults = UserDefaults(suiteName: "PrefsSyncEngineTests-\(UUID().uuidString)")!
    let store = ReaderPrefsStore(defaults: defaults)
    before(store, defaults)
    let clock = TestClock(start)
    let notifyChanges = TestClock(0)
    self.defaults = defaults
    self.store = store
    self.clock = clock
    self.notifyChanges = notifyChanges
    engine = PrefsSyncEngine(
      defaults: defaults, remote: server,
      read: { store.prefs }, write: { store.prefs = $0 },
      notifyChanged: { notifyChanges.ms += 1 },
      now: { clock.ms }, debounce: debounce)
  }

  func change(_ edit: (inout ReaderPrefs) -> Void) {
    clock.ms += 1_000
    edit(&store.prefs)
    engine.noteLocalChange()
  }

  func signIn(_ id: String = "user_a") async {
    engine.signedIn(id)
    await engine.sync()
  }
}

@MainActor
struct PrefsSyncEngineTests {
  @Test func signedOutNothingIsSent() async {
    let server = FakePrefsServer()
    let phone = Phone(server)
    phone.change { $0.accent = .violet }
    await phone.engine.sync()
    phone.engine.foreground()
    #expect(await server.requests == 0, "a signed-out reader's choices stay on the iPhone")
    #expect(phone.engine.status == .signedOut)
  }

  @Test func firstSignInUploadsThisIPhoneWhenTheAccountIsEmpty() async {
    let server = FakePrefsServer()
    let phone = Phone(server)
    phone.change { $0.accent = .violet }
    await phone.signIn()
    #expect(await server.row()?.fields["accent"]?.v == .string("violet"))
    #expect(phone.engine.status == .synced)
  }

  @Test func aSecondDeviceAdoptsTheAccountAndWritesNothingBack() async {
    let server = FakePrefsServer()
    let first = Phone(server)
    first.change { $0.accent = .violet; $0.interests = [.papers, .chips] }
    await first.signIn()

    let second = Phone(server, at: 50_000)
    await second.signIn()
    #expect(second.store.prefs.accent == .violet)
    #expect(second.store.prefs.interests == [.papers, .chips])
    #expect(second.engine.report == nil, "a fresh iPhone lost nothing")
    await second.engine.sync()
    #expect(await server.writes == 1, "adopting the account does not echo it back")
  }

  @Test func differentChoicesOnEachDeviceAreBothKept() async {
    let server = FakePrefsServer()
    let first = Phone(server)
    first.change { $0.accent = .violet }
    await first.signIn()

    let second = Phone(server, at: 30_000)
    second.change { $0.layout = .compact }
    await second.signIn()
    #expect(second.store.prefs.accent == .violet)
    #expect(second.store.prefs.layout == .compact)
    #expect(await server.row()?.fields["layout"]?.v == .string("compact"))

    await first.engine.sync()
    #expect(first.store.prefs.layout == .compact, "the first iPhone pulls the second one's choice")
  }

  @Test func theLaterChoiceWinsAndTheOtherCanBeTakenBack() async {
    let server = FakePrefsServer()
    let first = Phone(server)
    first.change { $0.accent = .violet }
    await first.signIn()

    let second = Phone(server, at: 40_000)
    second.change { $0.accent = .rose }
    await second.signIn()
    #expect(second.store.prefs.accent == .rose, "chosen later than the account's")
    #expect(await server.row()?.fields["accent"]?.v == .string("rose"))
    #expect(second.engine.report?.accountValues["accent"] == .string("violet"))

    second.clock.ms += 1_000
    second.engine.keep(.account)
    await second.engine.sync()
    #expect(second.store.prefs.accent == .violet)
    #expect(await server.row()?.fields["accent"]?.v == .string("violet"))
    #expect(second.engine.report == nil)
  }

  @Test func anOlderLocalChoiceLosesButIsReportedAndRestorable() async {
    let server = FakePrefsServer()
    let first = Phone(server, at: 90_000)
    first.change { $0.accent = .violet }
    await first.signIn()

    let second = Phone(server, at: 5_000)
    second.change { $0.accent = .rose }
    await second.signIn()
    #expect(second.store.prefs.accent == .violet)
    #expect(second.engine.report?.deviceValues["accent"] == .string("rose"))

    second.clock.ms = 100_000
    second.engine.keep(.device)
    await second.engine.sync()
    #expect(second.store.prefs.accent == .rose)
    #expect(await server.row()?.fields["accent"]?.v == .string("rose"))
  }

  @Test func aChoiceMadeBeforeSyncExistedIsNeverTreatedAsADefault() async {
    let server = FakePrefsServer()
    let first = Phone(server)
    first.change { $0.accent = .violet }
    await first.signIn()

    let upgraded = Phone(server, at: 60_000) { store, _ in store.prefs.accent = .rose }
    await upgraded.signIn()
    #expect(upgraded.store.prefs.accent == .violet, "the account's dated choice beats an undated one")
    #expect(upgraded.engine.report?.deviceValues["accent"] == .string("rose"), "but the loss is not silent")
  }

  @Test func notificationChoicesFollowTheAccountButTheMainSwitchStays() async {
    let server = FakePrefsServer()
    let first = Phone(server)
    first.clock.ms += 1_000
    first.defaults.set(true, forKey: SettingsKey.notifyEnabled)
    first.defaults.set(600, forKey: SettingsKey.notifyMinutes)
    first.defaults.set(false, forKey: SettingsKey.notifyTrending)
    first.engine.noteLocalChange()
    await first.signIn()
    let names = await server.row()?.fields.keys.map { $0 } ?? []
    #expect(!names.contains { $0.localizedCaseInsensitiveContains("enabled") })

    let second = Phone(server, at: 50_000)
    await second.signIn()
    #expect(NotifyChoices.read(second.defaults).minutes == 600)
    #expect(NotifyChoices.read(second.defaults).trending == false)
    #expect(second.defaults.bool(forKey: SettingsKey.notifyEnabled) == false, "permission is per iPhone")
    #expect(second.notifyChanges.ms == 1, "the scheduled banners follow the new time")
  }

  @Test func anOfflineChangeWaitsAndGoesOnTheNextReturn() async {
    let server = FakePrefsServer()
    await server.setOffline(true)
    let phone = Phone(server)
    await phone.signIn()
    phone.change { $0.layout = .newspaper }
    await phone.engine.sync()
    #expect(phone.engine.status == .pending)
    #expect(await server.row() == nil)

    await server.setOffline(false)
    phone.engine.foreground()
    await phone.engine.sync()
    #expect(await server.row()?.fields["layout"]?.v == .string("newspaper"))
    #expect(phone.engine.status == .synced)
  }

  @Test func aDebouncedPushThatLosesARaceMergesAndRetries() async throws {
    let server = FakePrefsServer()
    let first = Phone(server)
    await first.signIn()
    let second = Phone(server, at: 20_000, debounce: .milliseconds(20))
    await second.signIn()

    first.change { $0.accent = .green }
    await first.engine.sync()
    second.change { $0.layout = .compact }
    var waited = 0
    while await server.row()?.fields["layout"]?.v != .string("compact"), waited < 100 {
      try await Task.sleep(for: .milliseconds(20))
      waited += 1
    }
    await second.engine.sync()
    let row = try #require(await server.row())
    #expect(row.fields["layout"]?.v == .string("compact"))
    #expect(row.fields["accent"]?.v == .string("green"), "the other phone's write is not overwritten")
    #expect(second.store.prefs.accent == .green)
    #expect(await server.conflicts >= 1, "the stale revision was refused first")
  }

  @Test func accountFieldsThisBuildDoesNotKnowSurvive() async {
    let server = FakePrefsServer()
    let timelines = JSONValue.object(["papers": .object(["keywords": .array([.string("agents")])])])
    await server.seed(PrefsDocument(fields: ["timelines": PrefsField(v: timelines, t: 7_000)]), for: "user_a")
    let phone = Phone(server)
    await phone.signIn()
    phone.change { $0.layout = .compact }
    await phone.engine.sync()
    #expect(await server.row()?.fields["timelines"]?.v == timelines)
    #expect(await server.row()?.fields["layout"]?.v == .string("compact"))
  }

  @Test func aValueThisBuildCannotReadIsSentBackUnchanged() async throws {
    let server = FakePrefsServer()
    let newer = JSONValue.array([.string("papers"), .string("notARealTopic")])
    await server.seed(PrefsDocument(fields: ["interests": PrefsField(v: newer, t: 7_000)]), for: "user_a")
    let phone = Phone(server, debounce: .milliseconds(20))
    await phone.signIn()
    #expect(phone.store.prefs.interests == [.papers], "a topic from a newer build drops locally")
    #expect(phone.engine.report == nil, "that is not a choice the reader lost")

    phone.change { $0.layout = .compact }
    var waited = 0
    while await server.row()?.fields["layout"]?.v != .string("compact"), waited < 100 {
      try await Task.sleep(for: .milliseconds(20))
      waited += 1
    }
    let row = try #require(await server.row())
    #expect(row.fields["layout"]?.v == .string("compact"))
    #expect(row.fields["interests"]?.v.sameValue(as: newer) == true, "the older build never strips the account")
    await phone.engine.sync()
    #expect(phone.engine.report == nil)
  }

  // In the app nothing calls noteLocalChange: ReaderPrefsStore and the
  // @AppStorage rows write UserDefaults, and the engine's observer sees it.
  @Test func aChangeSavedToUserDefaultsIsPushedWithNoExplicitCall() async throws {
    let server = FakePrefsServer()
    let phone = Phone(server, debounce: .milliseconds(20))
    await phone.signIn()
    phone.clock.ms += 1_000
    phone.store.prefs.accent = .blue
    phone.defaults.set(480, forKey: SettingsKey.notifyMinutes)
    var waited = 0
    while await server.row()?.fields[SyncedPrefs.notifyMinutes]?.v != .int(480), waited < 100 {
      try await Task.sleep(for: .milliseconds(20))
      waited += 1
    }
    #expect(await server.row()?.fields[SyncedPrefs.notifyMinutes]?.v == .int(480))
    #expect(await server.row()?.fields["accent"]?.v == .string("blue"))
  }

  @Test func signOutKeepsTheLocalCopyAndStopsSending() async {
    let server = FakePrefsServer()
    let phone = Phone(server)
    phone.change { $0.accent = .violet }
    await phone.signIn()
    let before = await server.requests
    phone.engine.signedOut()
    phone.change { $0.accent = .blue }
    await phone.engine.sync()
    #expect(phone.store.prefs.accent == .blue)
    #expect(await server.requests == before)
  }

  @Test func anotherAccountsChoicesDoNotOverrideThisAccount() async {
    let server = FakePrefsServer()
    let phone = Phone(server, at: 90_000)
    phone.change { $0.accent = .violet }
    await phone.signIn("user_a")
    phone.engine.signedOut()

    await server.seed(PrefsDocument(fields: ["accent": PrefsField(v: .string("rose"), t: 5_000)]), for: "user_b")
    await server.use("user_b")
    await phone.signIn("user_b")
    #expect(phone.store.prefs.accent == .rose, "user_b's account is not overwritten by user_a's choices")
    #expect(phone.engine.report == nil)
    #expect(await server.row("user_a")?.fields["accent"]?.v == .string("violet"))
  }
}
