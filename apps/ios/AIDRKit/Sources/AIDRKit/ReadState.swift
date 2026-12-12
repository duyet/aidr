import Foundation

public struct ReadState: Equatable, Sendable {
  public static let keepDays = 14
  public static let cap = 600

  public private(set) var stamps: [String: TimeInterval]

  public init(stamps: [String: TimeInterval] = [:]) {
    var keyed: [String: TimeInterval] = [:]
    for (id, time) in stamps where !Self.key(id).isEmpty {
      keyed[Self.key(id)] = max(keyed[Self.key(id)] ?? 0, time)
    }
    self.stamps = keyed
  }

  public static func key(_ id: String) -> String {
    String(id.trimmingCharacters(in: .whitespaces).lowercased().prefix(8))
  }

  public var ids: Set<String> { Set(stamps.keys) }

  public func contains(_ id: String) -> Bool {
    stamps[Self.key(id)] != nil
  }

  public mutating func record(_ id: String, at date: Date) {
    let key = Self.key(id)
    guard !key.isEmpty, stamps[key] == nil else { return }
    stamps[key] = date.timeIntervalSince1970
  }

  public mutating func prune(now: Date) {
    let floor = now.timeIntervalSince1970 - TimeInterval(Self.keepDays * 24 * 60 * 60)
    stamps = stamps.filter { $0.value >= floor }
    guard stamps.count > Self.cap else { return }
    let kept = stamps.sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }.prefix(Self.cap)
    stamps = Dictionary(uniqueKeysWithValues: kept.map { ($0.key, $0.value) })
  }
}

public struct ReadStateStore {
  public static let defaultsKey = "aidr.read.stories"
  public static let showReadKey = "aidr.read.showRead"
  #if DEBUG
  public static let resetKey = "aidr.read.reset"
  #endif

  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  public func load(now: Date = .now) -> ReadState {
    let raw = defaults.dictionary(forKey: Self.defaultsKey) ?? [:]
    var state = ReadState(stamps: raw.compactMapValues { ($0 as? NSNumber)?.doubleValue })
    state.prune(now: now)
    return state
  }

  public func save(_ state: ReadState, now: Date = .now) {
    var pruned = state
    pruned.prune(now: now)
    defaults.set(pruned.stamps, forKey: Self.defaultsKey)
  }

  public var showRead: Bool {
    get { defaults.bool(forKey: Self.showReadKey) }
    nonmutating set { defaults.set(newValue, forKey: Self.showReadKey) }
  }

  public func clear() {
    defaults.removeObject(forKey: Self.defaultsKey)
    defaults.removeObject(forKey: Self.showReadKey)
  }
}
