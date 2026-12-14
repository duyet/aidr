import Foundation
import Observation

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
  case conflict(RemotePrefs?)
  case gone
}

public protocol PrefsRemote: Sendable {
  func fetch() async throws -> RemotePrefs?
  func store(_ doc: PrefsDocument, ifMatch etag: String?) async throws -> PrefsStoreOutcome
}

public enum PrefsSyncStatus: Equatable, Sendable {
  case signedOut
  case syncing
  case synced
  case pending
}

public struct PrefsSyncReport: Codable, Equatable, Sendable {
  public var deviceValues: [String: JSONValue] = [:]
  public var accountValues: [String: JSONValue] = [:]

  public var isEmpty: Bool { deviceValues.isEmpty && accountValues.isEmpty }
}

public enum PrefsSyncSide: Sendable {
  case device, account
}

struct PrefsSyncMeta: Codable, Equatable {
  var stamps: [String: Int64] = [:]
  var last: [String: JSONValue] = [:]
  var extra: [String: PrefsField] = [:]
  var seeded = false
  var user: String?
  var etag: String?
  var dirty = false
  var report: PrefsSyncReport?
  var shadow: [String: JSONValue] = [:]

  init() {}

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

@MainActor
@Observable
public final class PrefsSyncEngine {
  public static let metaKey = "aidr.prefsSync"

  public private(set) var status: PrefsSyncStatus = .signedOut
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
  @ObservationIgnored private var applying = false
  @ObservationIgnored private var observer: (any NSObjectProtocol)?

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
    observer = NotificationCenter.default.addObserver(
      forName: UserDefaults.didChangeNotification, object: defaults, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated { self?.noteLocalChange() }
    }
  }

  // MARK: Account

  public func signedIn(_ id: String) {
    guard user != id else { return }
    if let previous = meta.user, previous != id {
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

  public func signedOut() {
    pushTask?.cancel()
    user = nil
    status = .signedOut
  }

  public func accountDeleted() {
    signedOut()
    meta.user = nil
    meta.etag = nil
    meta.dirty = false
    meta.report = nil
    report = nil
    save()
  }

  public func foreground() {
    requestSync(quick: false)
  }

  // MARK: Local changes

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

  private func syncOnce(quick: Bool) async {
    guard let id = user else { return }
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
      for _ in 0..<3 {
        guard user == id else { return }
        let result = PrefsMerge.merge(local: localDocument(), cloud: cloud?.doc)
        let unchanged = cloud?.etag != nil && cloud?.etag == meta.etag
        apply(result, cloud: cloud?.doc, reportConflicts: !unchanged)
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

  /// `reportConflicts` is false when the account is the copy this device last synced: a difference is then
  /// this device's own later change, not another device's choice.
  private func apply(_ result: PrefsMergeResult, cloud: PrefsDocument?, reportConflicts: Bool) {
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

    if reportConflicts, !result.tookFromAccount.isEmpty || !result.keptFromDevice.isEmpty {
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
