import Foundation

/// The running iPhone design tests. Version A is the app as it is, B is the
/// change. `IOS_AB_TESTS` in `apps/web/src/lib/ab.ts` names the same tests and
/// says what each needs. To end one, build the winner in and delete its case.
public enum ABTest: String, CaseIterable, Sendable {
  case sentence = "ios_sentence"

  public var goal: ABGoal {
    switch self {
    case .sentence: .story
    }
  }
}

public enum ABGoal: Sendable { case story }
public enum ABVariant: String, Sendable { case a, b }

/// An install draws each version once and keeps it. It is counted once when it
/// meets the tested spot and once when it then reaches the goal, as a number on
/// aidr.today with no id. It follows Share anonymous usage, and a build that
/// sends nothing draws nothing, so it shows A. `-aidr.ab.ios_sentence b` shows B.
extension AnalyticsClient {
  static func abKey(_ test: ABTest) -> String { "aidr.ab.\(test.rawValue)" }

  public func abVariant(_ test: ABTest) -> ABVariant {
    if let drawn = defaults.string(forKey: Self.abKey(test)).flatMap(ABVariant.init) { return drawn }
    guard sending, isEnabled else { return .a }
    let drawn: ABVariant = Bool.random() ? .a : .b
    defaults.set(drawn.rawValue, forKey: Self.abKey(test))
    return drawn
  }

  public func abSeen(_ test: ABTest) { abCount(test, "seen") }

  public func abReached(_ goal: ABGoal) {
    for test in ABTest.allCases where test.goal == goal && defaults.bool(forKey: "\(Self.abKey(test)).seen") {
      abCount(test, "goal")
    }
  }

  private func abCount(_ test: ABTest, _ event: String) {
    guard sending, isEnabled, !api.offline else { return }
    let done = "\(Self.abKey(test)).\(event)"
    guard !defaults.bool(forKey: done), let request = abRequest(test, event) else { return }
    defaults.set(true, forKey: done)
    let session = api.session
    let defaults = defaults
    Task.detached(priority: .utility) {
      // A count that never arrived is not done: a goal must not outlive a lost "seen".
      let response = try? await session.data(for: request).1 as? HTTPURLResponse
      if response?.statusCode != 204 { defaults.removeObject(forKey: done) }
    }
  }

  func abRequest(_ test: ABTest, _ event: String) -> URLRequest? {
    let body = ["test": test.rawValue, "variant": abVariant(test).rawValue, "event": event]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) else { return nil }
    var request = api.urlRequest("api/ab")
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = 10
    return request
  }
}
