import Foundation

/// The story the reader left part-read, for one dismissible "Continue" row on
/// Today (DESIGN.md §5): opened in the last 7 days, scrolled past about 5%, and
/// not finished. Kept on this phone only.
public struct ContinueReading: Equatable, Sendable {
  public static let windowDays = 7
  /// Twentieths of the story: one step is 5%, the least that counts as started.
  public static let steps = 20
  /// 90% or more is read to the end.
  public static let doneStep = 18

  public struct Entry: Codable, Equatable, Sendable {
    public var id: String
    /// 0 to `steps`.
    public var step: Int
    public var at: Date

    public init(id: String, step: Int, at: Date) {
      self.id = id
      self.step = step
      self.at = at
    }

    public var fraction: Double { Double(step) / Double(ContinueReading.steps) }
  }

  public private(set) var last: Entry?
  /// Stories the reader closed the row for, by their 8-character key.
  public private(set) var dismissed: Set<String>

  public init(last: Entry? = nil, dismissed: Set<String> = []) {
    self.last = last
    self.dismissed = dismissed
  }

  /// How far down the story the reader is, in twentieths. 0 at the top.
  public static func step(offsetY: CGFloat, contentHeight: CGFloat, containerHeight: CGFloat) -> Int {
    let range = contentHeight - containerHeight
    guard range > 1, offsetY.isFinite else { return 0 }
    let fraction = min(max(offsetY / range, 0), 1)
    return Int((fraction * CGFloat(steps)).rounded(.down))
  }

  /// The reader is `step` twentieths into the story. A story only glanced at
  /// (under one step) does not replace the one left part-read.
  public mutating func record(_ id: String, step: Int, at date: Date) {
    guard step >= 1 else { return }
    if let last, ReadState.key(last.id) == ReadState.key(id), last.step == step { return }
    last = Entry(id: id, step: min(step, Self.steps), at: date)
  }

  /// The reader closed the row: it does not come back for this story.
  public mutating func dismiss(_ id: String) {
    dismissed.insert(ReadState.key(id))
  }

  /// The story to offer, or nil: none, older than 7 days, finished, or dismissed.
  public func candidate(now: Date) -> Entry? {
    guard let last, last.step >= 1, last.step < Self.doneStep,
      !dismissed.contains(ReadState.key(last.id)),
      now.timeIntervalSince(last.at) <= TimeInterval(Self.windowDays * 86_400)
    else { return nil }
    return last
  }
}

/// ContinueReading in UserDefaults.
public struct ContinueReadingStore {
  public static let defaultsKey = "aidr.continue"

  private struct Saved: Codable {
    var last: ContinueReading.Entry?
    var dismissed: [String]
  }

  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  public func load() -> ContinueReading {
    guard let data = defaults.data(forKey: Self.defaultsKey),
      let saved = try? JSONDecoder().decode(Saved.self, from: data)
    else { return ContinueReading() }
    return ContinueReading(last: saved.last, dismissed: Set(saved.dismissed))
  }

  /// Keeps only the last 50 dismissed keys: the row offers one story at a time.
  public func save(_ state: ContinueReading) {
    let saved = Saved(last: state.last, dismissed: Array(state.dismissed.sorted().suffix(50)))
    if let data = try? JSONEncoder().encode(saved) { defaults.set(data, forKey: Self.defaultsKey) }
  }

  public func clear() { defaults.removeObject(forKey: Self.defaultsKey) }
}
