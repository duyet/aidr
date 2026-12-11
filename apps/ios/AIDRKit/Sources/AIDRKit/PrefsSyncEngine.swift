import Foundation
import Observation

/// The account's copy as the server answered it.
public struct RemotePrefs: Equatable, Sendable {
  public var doc: PrefsDocument
  public var etag: String

  public init(doc: PrefsDocument, etag: String) {
    self.doc = doc
    self.etag = etag
  }
}

public enum PrefsStoreOutcome: Equatable, Sendable {
  case stored(RemotePrefs)
  /// Someone wrote since the copy named by If-Match: here is the current one,
  /// nil when the row is gone.
  case conflict(RemotePrefs?)
  /// The account was deleted.
  case gone
}

/// The account's copy on the server. `PrefsClient` in the app, a fake in tests.
public protocol PrefsRemote: Sendable {
  /// Nil when the account has no copy yet.
  func fetch() async throws -> RemotePrefs?
  /// `etag` nil creates the copy and fails if one exists.
  func store(_ doc: PrefsDocument, ifMatch etag: String?) async throws -> PrefsStoreOutcome
}

public enum PrefsSyncStatus: Equatable, Sendable {
  case signedOut
  case syncing
  case synced
  /// A change waits for a connection; it goes on the next return to the app.
  case pending
}

/// The fields one merge settled against one side's real choice, with the
/// value that lost, so the reader can take it back.
public struct PrefsSyncReport: Codable, Equatable, Sendable {
  /// What this iPhone had where the account's value replaced it.
  public var deviceValues: [String: JSONValue] = [:]
  /// What the account had where this iPhone's value replaced it.
  public var accountValues: [String: JSONValue] = [:]

  public var isEmpty: Bool { deviceValues.isEmpty && accountValues.isEmpty }
}

public enum PrefsSyncSide: Sendable {
  case device, account
}

/// What the sync remembers between launches, saved as JSON under `metaKey`.
struct PrefsSyncMeta: Codable, Equatable {
  /// When each field was last chosen on this iPhone or adopted from the account.
  var stamps: [String: Int64] = [:]
  /// The values when they were last stamped, to tell a new choice from none.
  var last: [String: JSONValue] = [:]
  /// Account fields this build does not read, sent back unchanged.
  var extra: [String: PrefsField] = [:]
  var seeded = false
  /// The account this iPhone last synced with.
  var user: String?
  var etag: String?
  /// A change has not reached the account yet: the offline queue.
  var dirty = false
  var report: PrefsSyncReport?
  /// Account values this build could not read into its choices (a topic
  /// from a newer build). Sent back as they are until the reader changes
  /// that choice here, so an older build never strips them from the account.
  var shadow: [String: JSONValue] = [:]

  init() {}

  /// A key missing from an older save keeps its default instead of resetting
  /// everything, as ReaderPrefs decoding does.
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    stamps = (try? c.decodeIfPresent([String: Int64].self, forKey: .stamps)) ?? [:]
    last = (try? c.decodeIfPresent([String: JSONValue].self, forKey: .last)) ?? [:]
    extra = (try? c.decodeIfPresent([String: PrefsField].self, forKey: .extra)) ?? [:]
    seeded = (try? c.decodeIfPresent(Bool.self, forKey: .seeded)) ?? false
    user = try? c.decodeIfPresent(String.self, forKey: .user)
    etag = try? c.decodeIfPresent(String.self, forKey: .etag)
    dirty = (try? c.decodeIfPresent(Bool.self, forKey: .dirty)) ?? false
    report = try? c.decodeIfPresent(PrefsSyncReport.self, forKey: .report)
    shadow = (try? c.decodeIfPresent([String: JSONValue].self, forKey: .shadow)) ?? [:]
  }
}

/// Keeps the reader's preferences in step with their account.
///
/// Signed out it only stamps each change with its time, on this iPhone, and
/// sends nothing. Signed in it merges with the account (`PrefsMerge`), then
/// pushes each change a few seconds after the last one, pulls on every return
/// to the foreground, and keeps an unsent change until a push succeeds.
/// Sign-out keeps the local copy.
@MainActor
@Observable
public final class PrefsSyncEngine {
  public static let metaKey = "aidr.prefsSync"

  public private(set) var status: PrefsSyncStatus = .signedOut
  /// Set after a merge in which one side's real choice lost.
  public private(set) var report: PrefsSyncReport?

  @ObservationIgnored private var meta: PrefsSyncMeta
  @ObservationIgnored private var user: String?
  @ObservationIgnored private let defaults: UserDefaults
  @ObservationIgnored private let remote: any PrefsRemote
  @ObservationIgnored private let read: @MainActor () -> ReaderPrefs
  @ObservationIgnored private let write: @MainActor (ReaderPrefs) -> Void
  @ObservationIgnored private let notifyChanged: @MainActor () -> Void
  @ObservationIgnored private let now: @MainActor () -> Int64
  @ObservationIgnored private let debounce: Duration
  @ObservationIgnored private var pushTask: Task<Void, Never>?
  @ObservationIgnored private var running: Task<Void, Never>?
  @ObservationIgnored private var rerun = false
  /// True while merged values are written, so those writes are not stamped as choices.
  @ObservationIgnored private var applying = false
  @ObservationIgnored private var observer: (any NSObjectProtocol)?

  /// `notifyChanged` runs after the account changed a notification choice,
  /// so the scheduled banners follow it.
  public init(
    defaults: UserDefaults = .standard,
    remote: any PrefsRemote,
    read: @escaping @MainActor () -> ReaderPrefs,
    write: @escaping @MainActor (ReaderPrefs) -> Void,
    notifyChanged: @escaping @MainActor () -> Void = {},
    now: @escaping @MainActor () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) },
    debounce: Duration = .seconds(3)
  ) {
    self.defaults = defaults
    self.remote = remote
    self.read = read
    self.write = write
    self.notifyChanged = notifyChanged
    self.now = now
    self.debounce = debounce
    meta = defaults.data(forKey: Self.metaKey)
      .flatMap { try? JSONDecoder().decode(PrefsSyncMeta.self, from: $0) } ?? PrefsSyncMeta()
    report = meta.report
    seedIfNeeded()
    noteLocalChange()
    // ReaderPrefsStore saves to these defaults and the notification rows are
    // @AppStorage, so one observer sees every choice.
    observer = NotificationCenter.default.addObserver(
      forName: UserDefaults.didChangeNotification, object: defaults, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated { self?.noteLocalChange() }
    }
  }

  // MARK: Account

  /// The reader is signed in as `id`: merge with the account now.
  public func signedIn(_ id: String) {
    guard user != id else { return }
    if let previous = meta.user, previous != id {
      // This iPhone last synced another account. Its choices do not compete
      // with this account's: the account's values win where it has them.
      meta.stamps = [:]
      meta.extra = [:]
      meta.etag = nil
      meta.report = nil
      report = nil
    }
    user = id
    meta.user = id
    save()
    requestSync(quick: false)
  }

  /// Signed out, or not signed in yet at launch. Stops sending; keeps the
  /// local copy and what is needed to merge again on the next sign-in.
  public func signedOut() {
    pushTask?.cancel()
    user = nil
    status = .signedOut
  }

  /// Before the account is deleted: nothing more goes to it.
  public func accountDeleted() {
    signedOut()
    meta.user = nil
    meta.etag = nil
    meta.dirty = false
    meta.report = nil
    report = nil
    save()
  }

  /// Back in the foreground: pull what another device changed.
  public func foreground() {
    requestSync(quick: false)
  }

  // MARK: Local changes

  /// Stamps every value that changed since the last look. Cheap when nothing did.
  public func noteLocalChange() {
    guard !applying else { return }
    let current = currentValues()
    let time = now()
    var changed = false
    for (name, value) in current where !(meta.last[name].map { $0.sameValue(as: value) } ?? false) {
      meta.stamps[name] = time
      meta.shadow[name] = nil
      changed = true
    }
    guard changed else { return }
    meta.last = current
    if user != nil {
      meta.dirty = true
      status = .pending
    }
    save()
    if user != nil { schedulePush() }
  }

  /// Puts back the values that lost in the last merge, as new choices.
  public func keep(_ side: PrefsSyncSide) {
    guard let report = meta.report else { return }
    let chosen = side == .device ? report.deviceValues : report.accountValues
    var values = localValues()
    for (name, value) in chosen where values[name] != nil {
      values[name] = value
    }
    writeValues(values)
    let time = now()
    for name in chosen.keys where values[name] != nil {
      meta.stamps[name] = time
    }
    meta.report = nil
    self.report = nil
    if user != nil {
      meta.dirty = true
      status = .pending
      schedulePush()
    }
    save()
  }

  public func dismissReport() {
    meta.report = nil
    report = nil
    save()
  }

  // MARK: Sync

  /// Runs a sync, or joins the one running, and returns when it is done.
  public func sync() async {
    requestSync(quick: false)
    while let task = running { await task.value }
  }

  private func requestSync(quick: Bool) {
    guard user != nil else { return }
    if running != nil {
      rerun = true
      return
    }
    running = Task { [weak self] in
      var quick = quick
      while true {
        guard let self else { return }
        self.rerun = false
        await self.syncOnce(quick: quick)
        if !self.rerun {
          self.running = nil
          return
        }
        quick = false
      }
    }
  }

  private func schedulePush() {
    pushTask?.cancel()
    pushTask = Task { [weak self, debounce] in
      try? await Task.sleep(for: debounce)
      guard !Task.isCancelled else { return }
      self?.requestSync(quick: true)
    }
  }

  /// `quick`: a change with a known revision is written straight away; a
  /// conflict falls back to the merge. Otherwise pull, merge, apply, push.
  private func syncOnce(quick: Bool) async {
    guard let id = user else { return }
    // A choice whose change notice has not arrived yet is stamped first.
    noteLocalChange()
    status = .syncing
    do {
      var cloud: RemotePrefs?
      if quick, meta.dirty, let etag = meta.etag {
        switch try await remote.store(localDocument(), ifMatch: etag) {
        case .stored(let stored):
          return finish(stored.etag, for: id)
        case .conflict(let current):
          cloud = current
        case .gone:
          return gone(for: id)
        }
      } else {
        cloud = try await remote.fetch()
      }
      // A write that loses a race merges with the winner and tries again.
      for _ in 0..<3 {
        guard user == id else { return }
        let result = PrefsMerge.merge(local: localDocument(), cloud: cloud?.doc)
        apply(result, cloud: cloud?.doc)
        guard result.needsUpload else {
          return finish(cloud?.etag, for: id)
        }
        switch try await remote.store(result.merged, ifMatch: cloud?.etag) {
        case .stored(let stored):
          return finish(stored.etag, for: id)
        case .conflict(let current):
          cloud = current
        case .gone:
          return gone(for: id)
        }
      }
      if user == id { status = .pending }
    } catch {
      guard user == id else { return }
      meta.dirty = true
      save()
      status = .pending
    }
  }

  private func finish(_ etag: String?, for id: String) {
    guard user == id else { return }
    meta.etag = etag
    meta.dirty = false
    save()
    status = .synced
  }

  private func gone(for id: String) {
    guard user == id else { return }
    accountDeleted()
  }

  // MARK: Local copy

  private func currentValues() -> [String: JSONValue] {
    SyncedPrefs.values(prefs: read(), notify: NotifyChoices.read(defaults))
  }

  /// The choices as this iPhone holds them, with the account values it could not read put back.
  private func localValues() -> [String: JSONValue] {
    currentValues().merging(meta.shadow) { _, shadowed in shadowed }
  }

  private func localDocument() -> PrefsDocument {
    var fields = meta.extra
    for (name, value) in localValues() {
      fields[name] = PrefsField(v: value, t: meta.stamps[name] ?? 0)
    }
    return PrefsDocument(fields: fields)
  }

  /// An install from before sync has choices with no stamp. Each one that
  /// differs from the default gets stamp 1: a real choice, older than any
  /// account value. So it is never mistaken for an untouched default, and a
  /// sign-in where the account wins it reports the loss.
  private func seedIfNeeded() {
    guard !meta.seeded else { return }
    let fresh = SyncedPrefs.defaults
    let current = currentValues()
    for (name, value) in current where meta.stamps[name] == nil {
      if let untouched = fresh[name], untouched.sameValue(as: value) { continue }
      meta.stamps[name] = 1
    }
    meta.last = current
    meta.seeded = true
    save()
  }

  /// Takes the merged values: stamps from the merge, unknown fields kept for
  /// the next write, the report for what lost.
  private func apply(_ result: PrefsMergeResult, cloud: PrefsDocument?) {
    let current = localValues()
    var values = current
    var extra: [String: PrefsField] = [:]
    for (name, field) in result.merged.fields {
      if current[name] != nil {
        values[name] = field.v
        meta.stamps[name] = field.t
      } else {
        extra[name] = field
      }
    }
    meta.extra = extra

    if !result.tookFromAccount.isEmpty || !result.keptFromDevice.isEmpty {
      var report = meta.report ?? PrefsSyncReport()
      for name in result.tookFromAccount where report.deviceValues[name] == nil {
        report.deviceValues[name] = current[name]
      }
      for name in result.keptFromDevice where report.accountValues[name] == nil {
        report.accountValues[name] = cloud?.fields[name]?.v
      }
      meta.report = report
      self.report = report
    }

    if values.contains(where: { name, value in !(current[name]?.sameValue(as: value) ?? false) }) {
      writeValues(values)
    }
    save()
  }

  /// Writes values into ReaderPrefs and the notification keys without
  /// stamping them. `last` becomes what was really written: a value this
  /// build cannot read stays the account's and is never pushed back as a default.
  private func writeValues(_ values: [String: JSONValue]) {
    let notifyBefore = NotifyChoices.read(defaults)
    let (prefs, notify) = SyncedPrefs.apply(values, prefs: read(), notify: notifyBefore)
    applying = true
    if prefs != read() { write(prefs) }
    if notify != notifyBefore { notify.write(defaults) }
    applying = false
    let written = currentValues()
    meta.last = written
    meta.shadow = values.filter { name, value in
      guard let kept = written[name] else { return false }
      return !kept.sameValue(as: value)
    }
    save()
    if notify != notifyBefore { notifyChanged() }
  }

  private func save() {
    guard let data = try? JSONEncoder().encode(meta) else { return }
    let wasApplying = applying
    applying = true
    defaults.set(data, forKey: Self.metaKey)
    applying = wasApplying
  }
}
