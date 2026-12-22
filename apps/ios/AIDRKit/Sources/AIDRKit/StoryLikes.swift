import Foundation

public struct StoryLikes: Equatable, Sendable {
  public static let cap = 1000

  public private(set) var stamps: [String: TimeInterval]

  public init(stamps: [String: TimeInterval] = [:]) {
    var keyed: [String: TimeInterval] = [:]
    for (id, time) in stamps where !ReadState.key(id).isEmpty {
      keyed[ReadState.key(id)] = max(keyed[ReadState.key(id)] ?? 0, time)
    }
    self.stamps = keyed
  }

  public func contains(_ id: String) -> Bool {
    stamps[ReadState.key(id)] != nil
  }

  @discardableResult
  public mutating func toggle(_ id: String, at date: Date) -> Bool {
    let key = ReadState.key(id)
    guard !key.isEmpty else { return false }
    if stamps.removeValue(forKey: key) != nil { return false }
    stamps[key] = date.timeIntervalSince1970
    if stamps.count > Self.cap {
      let kept = stamps.sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }.prefix(Self.cap)
      stamps = Dictionary(uniqueKeysWithValues: kept.map { ($0.key, $0.value) })
    }
    return true
  }

  /// Hearts drawn next to the icon. `voteNet` is everyone else's votes. The
  /// heart on this phone is not in that number, so a liked story counts as one more.
  public static func shownCount(voteNet: Int?, liked: Bool = false) -> Int {
    max(0, voteNet ?? 0) + (liked ? 1 : 0)
  }
}

public struct StoryLikesStore {
  public static let defaultsKey = "aidr.likes.stories"

  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  public func load() -> StoryLikes {
    let raw = defaults.dictionary(forKey: Self.defaultsKey) ?? [:]
    return StoryLikes(stamps: raw.compactMapValues { ($0 as? NSNumber)?.doubleValue })
  }

  public func save(_ likes: StoryLikes) {
    defaults.set(likes.stamps, forKey: Self.defaultsKey)
  }

  public func clear() {
    defaults.removeObject(forKey: Self.defaultsKey)
  }
}
