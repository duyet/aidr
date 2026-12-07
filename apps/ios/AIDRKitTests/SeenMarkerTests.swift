import Foundation
import Testing
import os

@testable import AIDRKit

/// The app tells the server once a day that it was opened, with no identifier.
/// These tests pin the contract the server counts on: one mark per open, a
/// retry after a failure, and nothing stored beyond three flags.
struct SeenMarkerTests {
  private static func defaults() -> UserDefaults {
    UserDefaults(suiteName: "seen-" + UUID().uuidString)!
  }

  private static func date(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso)!
  }

  /// A clock the test can move.
  private final class Clock: @unchecked Sendable {
    private let value: OSAllocatedUnfairLock<Date>
    init(_ iso: String) { value = OSAllocatedUnfairLock(initialState: SeenMarkerTests.date(iso)) }
    var now: Date { value.withLock { $0 } }
    func set(_ iso: String) { value.withLock { $0 = SeenMarkerTests.date(iso) } }
  }

  private func marker(_ defaults: UserDefaults, _ clock: Clock) -> SeenMarker {
    SeenMarker(defaults: defaults, now: { clock.now })
  }

  private func server(status: Int = 200) -> StubServer {
    StubServer { _ in .init(status: status, body: Data("{}".utf8)) }
  }

  private func seen(_ request: URLRequest) -> String? {
    request.value(forHTTPHeaderField: SeenMarker.headerName)
  }

  @Test func theFirstEverOpenCountsAsNewAndTheNextDayAsDay() {
    let clock = Clock("2026-12-07T23:59:00Z")
    let marker = marker(Self.defaults(), clock)
    #expect(marker.claim() == .first)
    marker.confirm()
    #expect(marker.claim() == nil)
    clock.set("2026-12-08T00:01:00Z")
    #expect(marker.claim() == .day)
  }

  @Test func theFirstOpenOfANewMonthCountsForTheMonth() {
    let clock = Clock("2026-12-30T10:00:00Z")
    let marker = marker(Self.defaults(), clock)
    #expect(marker.claim() == .first)
    marker.confirm()
    clock.set("2026-12-31T10:00:00Z")
    #expect(marker.claim() == .day)
    marker.confirm()
    clock.set("2027-01-01T00:00:00Z")
    #expect(marker.claim() == .month)
  }

  /// The server's day is UTC, so the app's must be too, or a reader near
  /// midnight would count on the wrong day.
  @Test func theDayChangesAtMidnightUTCNotLocalTime() {
    let clock = Clock("2026-12-07T23:30:00Z")
    let marker = marker(Self.defaults(), clock)
    _ = marker.claim()
    marker.confirm()
    clock.set("2026-12-07T23:59:59Z")
    #expect(marker.claim() == nil)
    clock.set("2026-12-08T00:00:00Z")
    #expect(marker.claim() != nil)
  }

  @Test func onlyThreeFlagsAreStoredAndNoIdentifier() {
    let defaults = Self.defaults()
    let marker = marker(defaults, Clock("2026-12-07T10:00:00Z"))
    _ = marker.claim()
    marker.confirm()
    let stored = defaults.dictionaryRepresentation().filter { $0.key.hasPrefix("aidr.") }
    #expect(Set(stored.keys) == [SeenMarker.dayKey, SeenMarker.monthKey, SeenMarker.everKey])
    #expect(stored[SeenMarker.dayKey] as? String == "2026-12-07")
    #expect(stored[SeenMarker.monthKey] as? String == "2026-12")
  }

  @Test func theAppSendsTheHeaderOncePerDay() async throws {
    let clock = Clock("2026-12-07T09:00:00Z")
    let server = server()
    let api = server.client(seen: marker(Self.defaults(), clock))
    _ = try await api.get("api/feed")
    _ = try await api.get("api/feed")
    _ = try await api.get("api/public")
    #expect(server.requests.map(seen) == ["n", nil, nil])
    clock.set("2026-12-08T09:00:00Z")
    _ = try await api.get("api/feed")
    #expect(server.requests.map(seen) == ["n", nil, nil, "d"])
  }

  @Test func theHeaderIsSentAgainAfterAFailedRequest() async throws {
    let clock = Clock("2026-12-07T09:00:00Z")
    let defaults = Self.defaults()
    let failing = server(status: 404)
    let api = failing.client(seen: marker(defaults, clock))
    await #expect(throws: APIError.self) { _ = try await api.get("api/feed") }
    #expect(defaults.string(forKey: SeenMarker.dayKey) == nil)
    // The same marker, a working server: the failed open is announced now.
    let working = server()
    let retry = working.client(seen: marker(defaults, clock))
    _ = try await retry.get("api/feed")
    #expect(working.requests.map(seen) == ["n"])
    #expect(failing.requests.map(seen) == ["n"])
  }

  /// A launch fires the feed, the story and the images' API calls together.
  /// Only one may carry the mark, or one open counts many times.
  @Test func oneOpenOfManyParallelRequestsCountsOnce() async throws {
    let server = server()
    let api = server.client(seen: marker(Self.defaults(), Clock("2026-12-07T09:00:00Z")))
    try await withThrowingTaskGroup(of: Void.self) { group in
      for path in ["api/feed", "api/public", "api/week/2026-W49", "api/calendar", "api/story/abc"] {
        group.addTask { _ = try await api.get(path) }
      }
      try await group.waitForAll()
    }
    #expect(server.requests.compactMap(seen) == ["n"])
  }

  @Test func aClientWithNoMarkerSendsNoHeader() async throws {
    let server = server()
    _ = try await server.client().get("api/feed")
    #expect(server.requests.compactMap(seen).isEmpty)
  }
}
