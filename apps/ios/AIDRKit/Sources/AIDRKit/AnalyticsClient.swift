import Foundation
import os

/// Anonymous product analytics with no SDK and no third-party domain. Events
/// wait in memory and go to `POST https://aidr.today/api/e` in small batches;
/// the Worker forwards the allowed ones to PostHog.
///
/// What it keeps: a random UUID in UserDefaults (`idKey`), never the IDFA, the
/// IDFV or the account id, and the switch `enabledKey`. Events are never
/// written to disk, a failed batch is dropped, and nothing is retried.
/// Turning the switch off clears the queue and deletes the id; turning it on
/// makes a new id, so the two periods cannot be joined.
public final class AnalyticsClient: @unchecked Sendable {
  public static let idKey = "aidr.analytics.id"
  public static let enabledKey = "aidr.analytics.enabled"
  public static let maxQueue = 50
  /// The Worker refuses more than 20 events a batch.
  public static let batchSize = 20
  public static let flushInterval: Duration = .seconds(30)

  /// Debug builds (UI tests, the screenshot fixture, `AIDR_OFFLINE`, a developer's
  /// run) send nothing, so a test never reaches production data.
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

  /// `sending` false makes every call a no-op: no id, no queue, no request.
  public init(api: APIClient, defaults: UserDefaults = .standard, sending: Bool) {
    self.api = api
    self.defaults = defaults
    self.sending = sending
    if sending, isEnabled { _ = identifier() }
  }

  /// On unless the reader turned it off.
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

  /// The id this phone sends, made on first use.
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

  /// `cold` once per process, `warm` for each return to the foreground.
  public func opened() {
    let first = state.withLock { state -> Bool in
      defer { state.launched = true }
      return !state.launched
    }
    track(.appOpen(first ? .cold : .warm))
  }

  /// Sends what is queued, up to 20 events a request. A batch that fails is
  /// dropped, and so is everything after it in this call: one failure ends the flush.
  public func flush() async {
    guard sending, isEnabled, !api.offline else { return }
    while let batch = takeBatch() {
      guard await post(batch) else {
        state.withLock { $0.queue.removeAll() }
        return
      }
    }
  }

  /// Flushes every 30 seconds until cancelled. Run it while the app is active.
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

  /// One request, no retry and no `X-AIDR-Seen`: this is not a content call, so
  /// it goes around `APIClient.send`, which would use up the day's open marker.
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

  /// Test seam: the queued events.
  var queued: [AnalyticsEvent] { state.withLock { $0.queue } }
}
