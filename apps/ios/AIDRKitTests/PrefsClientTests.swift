import AIDRKit
import Foundation
import Testing

/// The HTTP side of the account sync: the bearer token, the revision headers,
/// and nothing that links the day's open marker to an account.
struct PrefsClientTests {
  private static let token = ["session", "token"].joined(separator: "-")

  private func client(_ server: StubServer, token: String? = PrefsClientTests.token) -> PrefsClient {
    let seen = SeenMarker(defaults: UserDefaults(suiteName: "PrefsClientTests-\(UUID().uuidString)")!)
    return PrefsClient(api: server.client(seen: seen), token: { token })
  }

  @Test func anEmptyAccountReadsAsNil() async throws {
    let server = StubServer { _ in Reply(status: 404, body: Data(#"{"error":"not_found"}"#.utf8)) }
    #expect(try await client(server).fetch() == nil)
    let request = try #require(server.requests.first)
    #expect(request.httpMethod == "GET")
    #expect(request.url?.path == "/api/me/prefs")
    #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer \(Self.token)")
    #expect(request.value(forHTTPHeaderField: SeenMarker.headerName) == nil, "the open marker never travels with an account")
  }

  @Test func aStoredCopyComesWithItsRevision() async throws {
    let body = #"{"schemaVersion":1,"fields":{"accent":{"v":"rose","t":5}},"updatedAt":9}"#
    let server = StubServer { _ in Reply(headers: ["ETag": "\"3\""], body: Data(body.utf8)) }
    let remote = try #require(try await client(server).fetch())
    #expect(remote.etag == "\"3\"")
    #expect(remote.doc.fields["accent"] == PrefsField(v: .string("rose"), t: 5))
  }

  @Test func aFirstWriteCreatesAndALaterOneNamesTheRevision() async throws {
    let server = StubServer { request in
      Reply(headers: ["ETag": "\"2\""], body: request.httpBodyStream.map(Self.read) ?? request.httpBody ?? Data())
    }
    let doc = PrefsDocument(fields: ["layout": PrefsField(v: .string("compact"), t: 7)])
    _ = try await client(server).store(doc, ifMatch: nil)
    _ = try await client(server).store(doc, ifMatch: "\"1\"")
    let (create, update) = (server.requests[0], server.requests[1])
    #expect(create.httpMethod == "PUT")
    #expect(create.value(forHTTPHeaderField: "If-None-Match") == "*")
    #expect(create.value(forHTTPHeaderField: "If-Match") == nil)
    #expect(update.value(forHTTPHeaderField: "If-Match") == "\"1\"")
  }

  @Test func aStaleWriteReturnsTheCurrentCopy() async throws {
    let body = #"{"error":"conflict","current":{"schemaVersion":1,"fields":{"accent":{"v":"blue","t":9}},"updatedAt":9}}"#
    let server = StubServer { _ in Reply(status: 412, headers: ["ETag": "\"4\""], body: Data(body.utf8)) }
    let outcome = try await client(server).store(PrefsDocument(), ifMatch: "\"3\"")
    let current = PrefsDocument(fields: ["accent": PrefsField(v: .string("blue"), t: 9)])
    #expect(outcome == .conflict(RemotePrefs(doc: current, etag: "\"4\"")))
  }

  @Test func aDeletedAccountIsGone() async throws {
    let server = StubServer { _ in Reply(status: 410) }
    #expect(try await client(server).store(PrefsDocument(), ifMatch: nil) == .gone)
  }

  @Test func withoutASessionNothingIsSent() async throws {
    let server = StubServer { _ in Reply() }
    await #expect(throws: PrefsSyncError.unauthorized) { try await client(server, token: nil).fetch() }
    #expect(server.requests.isEmpty)
  }

  private static func read(_ stream: InputStream) -> Data {
    stream.open()
    defer { stream.close() }
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 4096)
    while stream.hasBytesAvailable {
      let count = stream.read(&buffer, maxLength: buffer.count)
      if count <= 0 { break }
      data.append(buffer, count: count)
    }
    return data
  }
}
