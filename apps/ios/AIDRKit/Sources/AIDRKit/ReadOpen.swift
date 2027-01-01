import Foundation
import os

/// Stories already counted today, on this device. A new calendar day forgets yesterday.
/// The stored value is `yyyy-MM-dd` and then one story id per line.
enum ReadLog {
  static func day(_ date: Date, calendar: Calendar) -> String {
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  static func allows(_ id: String, on day: String, recorded: String?) -> Bool {
    guard !id.isEmpty, !id.contains(where: \.isNewline) else { return false }
    return !ids(on: day, recorded: recorded).contains(id)
  }

  static func remembering(_ id: String, on day: String, recorded: String?) -> String {
    var list = ids(on: day, recorded: recorded)
    if !list.contains(id) { list.append(id) }
    return ([day] + list).joined(separator: "\n")
  }

  static func forgetting(_ id: String, recorded: String?) -> String? {
    guard let recorded else { return nil }
    let lines = recorded.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
    guard let day = lines.first, !day.isEmpty else { return nil }
    let list = lines.dropFirst().filter { !$0.isEmpty && $0 != id }
    return ([day] + list).joined(separator: "\n")
  }

  private static func ids(on day: String, recorded: String?) -> [String] {
    guard let recorded else { return [] }
    let lines = recorded.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
    guard lines.first == day else { return [] }
    return lines.dropFirst().filter { !$0.isEmpty }
  }
}

private let readGate = OSAllocatedUnfairLock(initialState: ())

extension AnalyticsClient {
  static let readKey = "aidr.read.opens"

  /// One open, remembered for this calendar day before the request leaves.
  /// A response other than 204 forgets it, so the next open can try again.
  /// Nothing is sent from a build that does not send, while the switch is off, or offline.
  public func storyOpened(_ id: String, now: Date = .now, calendar: Calendar = .current) {
    guard let request = readRequest(id: id, now: now, calendar: calendar) else { return }
    let session = api.session
    let defaults = defaults
    Task.detached(priority: .utility) {
      let response = try? await session.data(for: request).1 as? HTTPURLResponse
      guard response?.statusCode != 204 else { return }
      readGate.withLock { _ in
        let next = ReadLog.forgetting(id, recorded: defaults.string(forKey: AnalyticsClient.readKey))
        if let next {
          defaults.set(next, forKey: AnalyticsClient.readKey)
        } else {
          defaults.removeObject(forKey: AnalyticsClient.readKey)
        }
      }
    }
  }

  func readRequest(id: String, now: Date = .now, calendar: Calendar = .current) -> URLRequest? {
    readGate.withLock {
      guard sending, isEnabled, !api.offline else { return nil }
      let day = ReadLog.day(now, calendar: calendar)
      let recorded = defaults.string(forKey: Self.readKey)
      guard ReadLog.allows(id, on: day, recorded: recorded) else { return nil }
      guard let request = openRequest(id) else { return nil }
      defaults.set(ReadLog.remembering(id, on: day, recorded: recorded), forKey: Self.readKey)
      return request
    }
  }

  private func openRequest(_ id: String) -> URLRequest? {
    let body = ["channel": "ios", "item_id": id, "kind": "open"]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) else { return nil }
    var request = api.urlRequest("api/read")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 10
    return request
  }
}
