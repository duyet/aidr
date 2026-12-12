import Foundation
import os

public final class AnalyticsClient: @unchecked Sendable {
  public static let idKey = "aidr.analytics.id"
  public static let enabledKey = "aidr.analytics.enabled"
  public static let maxQueue = 50
  public static let batchSize = 20
  public static let flushInterval: Duration = .seconds(30)

  public static let shared = AnalyticsClient(api: APIClient(seen: nil), sending: AnalyticsClient.releaseBuild)

  #if DEBUG
  private static let releaseBuild = false
  #else
  private static let releaseBuild = true
  #endif

  private struct State {
    var queue: [AnalyticsEvent] = []
    var launched = false
  }

  private let api: APIClient
  private let defaults: UserDefaults
  private let sending: Bool
  private let state = OSAllocatedUnfairLock(initialState: State())

  public init(api: APIClient, defaults: UserDefaults = .standard, sending: Bool) {
    self.api = api
    self.defaults = defaults
    self.sending = sending
    if sending, isEnabled { _ = identifier() }
  }

  public var isEnabled: Bool { defaults.object(forKey: Self.enabledKey) as? Bool ?? true }

  public func setEnabled(_ on: Bool) {
    defaults.set(on, forKey: Self.enabledKey)
    if on {
      if sending { _ = identifier() }
    } else {
      state.withLock { $0.queue.removeAll() }
      defaults.removeObject(forKey: Self.idKey)
    }
  }

  private func identifier() -> String {
    if let id = defaults.string(forKey: Self.idKey) { return id }
    let id = UUID().uuidString.lowercased()
    defaults.set(id, forKey: Self.idKey)
    return id
  }

  public func track(_ event: AnalyticsEvent) {
    guard sending, isEnabled else { return }
    state.withLock {
      $0.queue.append(event)
      if $0.queue.count > Self.maxQueue { $0.queue.removeFirst($0.queue.count - Self.maxQueue) }
    }
  }

  public func opened() {
    let first = state.withLock { state -> Bool in
      defer { state.launched = true }
      return !state.launched
    }
    track(.appOpen(first ? .cold : .warm))
  }

  public func flush() async {
    guard sending, isEnabled, !api.offline else { return }
    while let batch = takeBatch() {
      guard await post(batch) else {
        state.withLock { $0.queue.removeAll() }
        return
      }
    }
  }

  public func run() async {
    while !Task.isCancelled {
      try? await Task.sleep(for: Self.flushInterval)
      if Task.isCancelled { return }
      await flush()
    }
  }

  private func takeBatch() -> [AnalyticsEvent]? {
    state.withLock {
      guard !$0.queue.isEmpty else { return nil }
      let batch = Array($0.queue.prefix(Self.batchSize))
      $0.queue.removeFirst(batch.count)
      return batch
    }
  }

  func request(for batch: [AnalyticsEvent]) -> URLRequest? {
    guard isEnabled else { return nil }
    let body: [String: Any] = [
      "id": identifier(),
      "events": batch.map { ["name": $0.name, "params": $0.params] },
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) else { return nil }
    var request = api.urlRequest("api/e")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 10
    return request
  }

  private func post(_ batch: [AnalyticsEvent]) async -> Bool {
    guard let request = request(for: batch) else { return false }
    guard let (_, response) = try? await api.session.data(for: request),
      let status = (response as? HTTPURLResponse)?.statusCode
    else { return false }
    return (200..<300).contains(status)
  }

  var queued: [AnalyticsEvent] { state.withLock { $0.queue } }
}
