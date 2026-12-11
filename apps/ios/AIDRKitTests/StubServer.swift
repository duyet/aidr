import AIDRKit
import Foundation
import os

/// URLProtocol that answers from a closure, so request code runs with no network.
final class StubURLProtocol: URLProtocol, @unchecked Sendable {
  struct Reply: Sendable {
    var status = 200
    var headers: [String: String] = [:]
    var body = Data()
    /// Hands the body over in pieces of this many bytes, as a network does. Nil sends it whole.
    var chunk: Int?
  }

  typealias Handler = @Sendable (URLRequest) -> Reply

  private static let handlers = OSAllocatedUnfairLock(initialState: [String: Handler]())

  static func register(host: String, _ handler: @escaping Handler) {
    handlers.withLock { $0[host] = handler }
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let host = url.host(),
      let handler = Self.handlers.withLock({ $0[host] })
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
      return
    }
    let reply = handler(request)
    let response = HTTPURLResponse(
      url: url, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers)!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    let size = max(reply.chunk ?? reply.body.count, 1)
    for start in stride(from: 0, to: reply.body.count, by: size) {
      client?.urlProtocol(self, didLoad: reply.body.subdata(in: start..<min(start + size, reply.body.count)))
    }
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

typealias Reply = StubURLProtocol.Reply

/// One fake origin per test (a unique host), recording every request it gets.
final class StubServer: @unchecked Sendable {
  let base: URL
  let session: URLSession
  private let log = OSAllocatedUnfairLock(initialState: [URLRequest]())

  init(_ handler: @escaping StubURLProtocol.Handler) {
    let host = "s-" + UUID().uuidString.lowercased() + ".stub"
    base = URL(string: "https://\(host)")!
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [StubURLProtocol.self]
    config.urlCache = nil
    session = URLSession(configuration: config)
    let log = log
    StubURLProtocol.register(host: host) { request in
      log.withLock { $0.append(request) }
      return handler(request)
    }
  }

  var requests: [URLRequest] { log.withLock { $0 } }

  /// `seen` is nil unless a test asks for a marker, so no test touches the real UserDefaults.
  func client(seen: SeenMarker? = nil) -> APIClient {
    APIClient(
      base: base, session: session, identity: ClientIdentity(version: "0.1.0", build: "1", osVersion: "26.5"),
      seen: seen)
  }
}
