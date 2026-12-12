import Foundation

public struct ContinueReading: Equatable, Sendable {
  public static let windowDays = 7
  public static let steps = 20
  public static let doneStep = 18

  public struct Entry: Codable, Equatable, Sendable {
    public var id: String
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
  public private(set) var dismissed: Set<String>

  public init(last: Entry? = nil, dismissed: Set<String> = []) {
    self.last = last
    self.dismissed = dismissed
  }

  public static func step(offsetY: CGFloat, contentHeight: CGFloat, containerHeight: CGFloat) -> Int {
    let range = contentHeight - containerHeight
    guard range > 1, offsetY.isFinite else { return 0 }
    let fraction = min(max(offsetY / range, 0), 1)
    return Int((fraction * CGFloat(steps)).rounded(.down))
  }

  public mutating func record(_ id: String, step: Int, at date: Date) {
    guard step >= 1 else { return }
    if let last, ReadState.key(last.id) == ReadState.key(id), last.step == step { return }
    last = Entry(id: id, step: min(step, Self.steps), at: date)
  }

  public mutating func dismiss(_ id: String) {
    dismissed.insert(ReadState.key(id))
  }

  public func candidate(now: Date) -> Entry? {
    guard let last, last.step >= 1, last.step < Self.doneStep,
      !dismissed.contains(ReadState.key(last.id)),
      now.timeIntervalSince(last.at) <= TimeInterval(Self.windowDays * 86_400)
    else { return nil }
    return last
  }
}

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

  public func save(_ state: ContinueReading) {
    let saved = Saved(last: state.last, dismissed: Array(state.dismissed.sorted().suffix(50)))
    if let data = try? JSONEncoder().encode(saved) { defaults.set(data, forKey: Self.defaultsKey) }
  }

  public func clear() { defaults.removeObject(forKey: Self.defaultsKey) }
}
