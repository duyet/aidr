import Foundation

/// The stories the reader liked, on this phone. Votes on aidr.today need a
/// signed-in account and the app has none, so a like stays local. Ids are the
/// same 8-character keys as ReadState. At most `cap` likes, newest first.
public struct StoryLikes: Equatable, Sendable {
  public static let cap = 1000

  /// Seconds since the epoch, by story key.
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

  /// Likes a story, or takes the like back. True when the story is now liked.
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

  /// The count shown beside a heart: the site's net votes, only when above
  /// zero. A local like is not added to it: the site never saw that like.
  public static func shownCount(voteNet: Int?) -> Int? {
    guard let voteNet, voteNet > 0 else { return nil }
    return voteNet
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
