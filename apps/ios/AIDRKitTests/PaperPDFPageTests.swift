@testable import AIDRKit
import Foundation
import Testing
import os

/// Page-at-a-time opening. The fixtures are hand-built text PDFs: one linearized
/// (page 1 and a xref before the rest of the file) and one ordinary (xref at the end).
struct PaperPDFPageTests {
  private static let linearizedB64 =
    "JVBERi0xLjQKMSAwIG9iago8PCAvTGluZWFyaXplZCAxIC9MIDAwMDAwMDA5NDMgL0ggWyAwIDAgXSAvTyA0IC9FIDAwMDAwMDA1NzQgL04gMiAvVCAwMDAwMDAwNzIwID4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDMxNCAwMDAwMCBuIAowMDAwMDAwMzYzIDAwMDAwIG4gCjAwMDAwMDA0MjggMDAwMDAgbiAKMDAwMDAwMDUxNyAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMiAwIFIgL1ByZXYgMDAwMDAwMDcyMCA+PgpzdGFydHhyZWYKMDAwMDAwMDEwNwolJUVPRgoyIDAgb2JqCjw8IC9UeXBlIC9DYXRhbG9nIC9QYWdlcyAzIDAgUiA+PgplbmRvYmoKMyAwIG9iago8PCAvVHlwZSAvUGFnZXMgL0NvdW50IDIgL0tpZHMgWyA0IDAgUiA2IDAgUiBdID4+CmVuZG9iago0IDAgb2JqCjw8IC9UeXBlIC9QYWdlIC9QYXJlbnQgMyAwIFIgL01lZGlhQm94IFsgMCAwIDIwMCAyMDAgXSAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCA5ID4+CnN0cmVhbQpQQUdFLU9ORQplbmRzdHJlYW0KZW5kb2JqCjYgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAzIDAgUiAvTWVkaWFCb3ggWyAwIDAgMjAwIDIwMCBdIC9Db250ZW50cyA3IDAgUiA+PgplbmRvYmoKNyAwIG9iago8PCAvTGVuZ3RoIDkgPj4Kc3RyZWFtClBBR0UtVFdPCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDgKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAzMTQgMDAwMDAgbiAKMDAwMDAwMDM2MyAwMDAwMCBuIAowMDAwMDAwNDI4IDAwMDAwIG4gCjAwMDAwMDA1MTcgMDAwMDAgbiAKMDAwMDAwMDU3NCAwMDAwMCBuIAowMDAwMDAwNjYzIDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgOCAvUm9vdCAyIDAgUiA+PgpzdGFydHhyZWYKNzIwCiUlRU9GCg=="
  private static let classicB64 =
    "JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9Db3VudCAyIC9LaWRzIFsgMyAwIFIgNSAwIFIgXSA+PgplbmRvYmoKMyAwIG9iago8PCAvVHlwZSAvUGFnZSAvUGFyZW50IDIgMCBSIC9NZWRpYUJveCBbIDAgMCAyMDAgMjAwIF0gL0NvbnRlbnRzIDQgMCBSID4+CmVuZG9iago0IDAgb2JqCjw8IC9MZW5ndGggOSA+PgpzdHJlYW0KUEFHRS1PTkUKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8IC9UeXBlIC9QYWdlIC9QYXJlbnQgMiAwIFIgL01lZGlhQm94IFsgMCAwIDIwMCAyMDAgXSAvQ29udGVudHMgNiAwIFIgPj4KZW5kb2JqCjYgMCBvYmoKPDwgL0xlbmd0aCA5ID4+CnN0cmVhbQpQQUdFLVRXTwplbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA3CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMjMgMDAwMDAgbiAKMDAwMDAwMDIxMiAwMDAwMCBuIAowMDAwMDAwMjY5IDAwMDAwIG4gCjAwMDAwMDAzNTggMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA3IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo0MTUKJSVFT0YK"

  private static func file(_ base64: String) throws -> Data {
    try #require(Data(base64Encoded: base64))
  }

  private static func earliestPageOne(_ file: Data) -> Int? {
    for count in 1...file.count {
      if PaperPDFPages.pageOne(prefix: Data(file.prefix(count)), fileLength: file.count) != nil { return count }
    }
    return nil
  }

  private func events(_ loader: PaperPDFLoader, _ url: URL, limit: Int? = nil) async throws -> [PaperPDFEvent] {
    var out: [PaperPDFEvent] = []
    for try await event in await loader.read(url, limit: limit) { out.append(event) }
    return out
  }

  private func opened(_ events: [PaperPDFEvent]) -> [PaperPDFPageDocument] {
    events.compactMap { if case .opened(let doc) = $0 { doc } else { nil } }
  }

  /// A Fast Web View file keeps page 1 in a prefix. That prefix is a page; one
  /// byte short of it is not, and it does not include the next page.
  @Test func aLinearizedPrefixExposesPageOneBeforeTheBodyIsComplete() throws {
    let file = try Self.file(Self.linearizedB64)
    let at = try #require(Self.earliestPageOne(file))
    #expect(at < file.count, "page 1 is in a prefix, not the whole file")
    let doc = try #require(PaperPDFPages.pageOne(prefix: Data(file.prefix(at)), fileLength: file.count))
    #expect(doc.complete == false)
    #expect(doc.pages == [0])
    #expect(doc.pageCount == 2)
    #expect(doc.pdf.range(of: Data("PAGE-ONE".utf8)) != nil)
    #expect(doc.pdf.range(of: Data("PAGE-TWO".utf8)) == nil)
    #expect(PaperPDFPages.pageOne(prefix: Data(file.prefix(at - 1)), fileLength: file.count) == nil)
  }

  /// The same prefix of an ordinary file is not a page: its xref is at the end.
  /// The whole file still yields each page on its own.
  @Test func aNonLinearizedFileDoesNotPretendToBeReadyFromAPrefix() throws {
    let file = try Self.file(Self.classicB64)
    let prefix = Data(file.prefix(file.count / 2))
    #expect(PaperPDFPages.pageOne(prefix: prefix, fileLength: file.count) == nil)
    #expect(PaperPDFPages.pageOne(prefix: file, fileLength: file.count) == nil, "no /Linearized, so a prefix is not page 1")
    #expect(PaperPDFPages.excerpt(prefix, pages: [0]) == nil)
    let first = try #require(PaperPDFPages.excerpt(file, pages: [0]))
    #expect(first.complete == false)
    #expect(first.pages == [0])
    #expect(first.pageCount == 2)
    #expect(first.pdf.range(of: Data("PAGE-ONE".utf8)) != nil)
    #expect(first.pdf.range(of: Data("PAGE-TWO".utf8)) == nil)
    let second = try #require(PaperPDFPages.excerpt(file, pages: [1]))
    #expect(second.pages == [1])
    #expect(second.pdf.range(of: Data("PAGE-TWO".utf8)) != nil)
    #expect(second.pdf.range(of: Data("PAGE-ONE".utf8)) == nil)
  }

  @Test func anAnnouncedSizePast64MBFailsClosed() async throws {
    let server = StubServer { _ in
      Reply(headers: ["Content-Length": "\(PaperPDFLoader.maxBytes + 1)"], body: Data("%PDF-1.4\n".utf8))
    }
    let loader = PaperPDFLoader(session: server.session)
    let url = server.base.appending(path: "pdf/huge")
    await #expect(throws: PaperPDFLoader.Failure.tooLarge) { try await self.events(loader, url) }
    #expect(await loader.cached(url) == nil)
  }

  @Test func bytesOverTheCapFailClosed() async throws {
    let body = Data("%PDF-1.4\n".utf8) + Data(repeating: 0x20, count: 400)
    let server = StubServer { _ in Reply(body: body) }
    let loader = PaperPDFLoader(session: server.session)
    let url = server.base.appending(path: "pdf/over")
    await #expect(throws: PaperPDFLoader.Failure.tooLarge) { try await self.events(loader, url, limit: 80) }
    #expect(await loader.cached(url) == nil)
  }

  @Test func aResponseThatIsNotAPDFFailsClosed() async throws {
    let html = StubServer { _ in Reply(body: Data("<html>Captcha</html>".utf8)) }
    let loader = PaperPDFLoader(session: html.session)
    let url = html.base.appending(path: "pdf/html")
    await #expect(throws: PaperPDFLoader.Failure.notPDF) { try await self.events(loader, url) }
    #expect(await loader.cached(url) == nil)

    let missing = StubServer { _ in Reply(status: 404, body: Data("nope".utf8)) }
    let missingLoader = PaperPDFLoader(session: missing.session)
    let gone = missing.base.appending(path: "pdf/missing")
    await #expect(throws: PaperPDFLoader.Failure.server(404)) { try await self.events(missingLoader, gone) }
    #expect(await missingLoader.cached(gone) == nil)

    let offline = StubServer { _ in Reply(status: 200) }
    let dead = URL(string: "https://nobody.stub/pdf/offline")!
    await #expect(throws: PaperPDFLoader.Failure.network) {
      try await self.events(PaperPDFLoader(session: offline.session), dead)
    }
  }

  @Test func cancellingTheOpenStopsTheTask() async throws {
    let gate = SplitGate()
    let host = SplitPDF.register(body: Data("%PDF-1.4\n".utf8), first: 0, ranges: false, gate: gate)
    let loader = PaperPDFLoader(session: SplitPDF.session())
    let url = URL(string: "https://\(host)/pdf/hang")!
    let task = Task {
      var out: [PaperPDFEvent] = []
      for try await event in await loader.read(url) { out.append(event) }
      // The stream ends its loop on cancellation instead of throwing, so the
      // task checks it: a cancelled open must not look like a clean empty one.
      try Task.checkCancellation()
      return out
    }
    defer {
      gate.allow()
      task.cancel()
    }
    #expect(await gate.waitStarted(), "the download started")
    task.cancel()
    await #expect(throws: CancellationError.self) { try await task.value }
    #expect(await gate.waitStopped(), "cancel reached the request")
    #expect(await loader.cached(url) == nil)
  }

  /// Cancelling ends the download's loop without an error, so half a file must
  /// not reach the session cache as the whole paper.
  @Test func cancellingMidDownloadCachesNothing() async throws {
    let file = try Self.file(Self.classicB64)
    let gate = SplitGate()
    let host = SplitPDF.register(body: file, first: file.count / 2, ranges: false, gate: gate)
    let loader = PaperPDFLoader(session: SplitPDF.session())
    let url = URL(string: "https://\(host)/pdf/half")!
    let received = OSAllocatedUnfairLock(initialState: false)
    let task = Task {
      for try await event in await loader.read(url) {
        if case .progress(let fraction?) = event, fraction > 0 { received.withLock { $0 = true } }
      }
    }
    defer {
      gate.allow()
      task.cancel()
    }
    #expect(await gate.waitStarted(), "the download started")
    for _ in 0..<50 where !received.withLock({ $0 }) { try await Task.sleep(for: .milliseconds(40)) }
    let gotHalf = received.withLock { $0 }
    #expect(gotHalf, "the first half is in hand")
    task.cancel()
    #expect(await gate.waitStopped(), "cancel reached the request")
    // The loader's own task unwinds after the cancel, so watch for a while.
    for _ in 0..<25 {
      if await loader.cached(url) != nil { break }
      try await Task.sleep(for: .milliseconds(40))
    }
    #expect(await loader.cached(url) == nil)
  }

  @Test func aBodyShorterThanItsAnnouncedLengthFailsClosed() async throws {
    let server = StubServer { _ in Reply(headers: ["Content-Length": "4096"], body: Data("%PDF-1.4\n".utf8)) }
    let loader = PaperPDFLoader(session: server.session)
    let url = server.base.appending(path: "pdf/short")
    await #expect(throws: PaperPDFLoader.Failure.network) { try await self.events(loader, url) }
    #expect(await loader.cached(url) == nil)
  }

  /// A download in progress is read back only as far as page 1 needs: the first
  /// 8 KB for the hint, then the prefix up to /E once that has arrived.
  @Test func pageOneNeverReadsBackTheWholeDownload() throws {
    let padding = Data(repeating: 0x20, count: 20_000)
    let linear = try Self.file(Self.linearizedB64)
    let end = try #require(Self.earliestPageOne(linear))
    func reads(_ file: Data, received: Int) -> (found: Bool, ranges: [Range<Int>]) {
      var ranges: [Range<Int>] = []
      let doc = PaperPDFPages.pageOne(received: received, fileLength: file.count) { range in
        ranges.append(range)
        return file.subdata(in: range)
      }
      return (doc != nil, ranges)
    }

    let early = reads(linear + padding, received: end - 1)
    #expect(!early.found)
    #expect(early.ranges == [0..<(end - 1)], "page 1 has not arrived, so only the hint is read")

    let ready = reads(linear + padding, received: linear.count + padding.count)
    #expect(ready.found)
    #expect(ready.ranges == [0..<8192, 0..<end])

    let classic = try Self.file(Self.classicB64) + padding
    let normal = reads(classic, received: classic.count)
    #expect(!normal.found)
    #expect(normal.ranges == [0..<8192])
  }

  @Test func theReaderSeesPageOneBeforeTheDownloadFinishes() async throws {
    let file = try Self.file(Self.linearizedB64)
    let at = try #require(Self.earliestPageOne(file))
    let gate = SplitGate()
    let host = SplitPDF.register(body: file, first: at, ranges: true, gate: gate)
    let loader = PaperPDFLoader(session: SplitPDF.session())
    let seen = OSAllocatedUnfairLock(initialState: [PaperPDFPageDocument]())
    let task = Task {
      for try await event in await loader.read(URL(string: "https://\(host)/pdf/lin")!) {
        if case .opened(let doc) = event { seen.withLock { $0.append(doc) } }
      }
    }
    defer {
      gate.allow()
      task.cancel()
    }
    #expect(await gate.waitStarted(), "the prefix was delivered")
    let early = await Self.waitFor(seen) { !$0.complete && $0.pages == [0] }
    let doc = try #require(early, "page 1 is open while the rest is held")
    #expect(gate.sentRest == false, "the rest of the body has not been sent")
    #expect(doc.pdf.range(of: Data("PAGE-ONE".utf8)) != nil)
    #expect(doc.pdf.range(of: Data("PAGE-TWO".utf8)) == nil)
    gate.allow()
    // Bounded on purpose: if the stream never finishes, the message says how
    // the task ended and what it delivered instead of hanging the job (#1454).
    let outcome = await Self.outcome(seconds: 10) { try await task.value }
    #expect(outcome == "finished", "\(outcome); seen: \(Self.described(seen))")
    #expect(seen.withLock { $0.contains { $0.complete && $0.pages.isEmpty } })
  }

  /// An ordinary file has nothing useful at the front. The tail is fetched by
  /// range, and page 1 is a real PDF before the body download is released.
  @Test func aNormalPDFShowsPageOneFromTheTailBeforeTheBodyArrives() async throws {
    let file = try Self.file(Self.classicB64)
    let gate = SplitGate()
    let host = SplitPDF.register(body: file, first: 32, ranges: true, gate: gate)
    let loader = PaperPDFLoader(session: SplitPDF.session())
    let seen = OSAllocatedUnfairLock(initialState: [PaperPDFPageDocument]())
    let task = Task {
      for try await event in await loader.read(URL(string: "https://\(host)/pdf/classic")!) {
        if case .opened(let doc) = event { seen.withLock { $0.append(doc) } }
      }
    }
    defer {
      gate.allow()
      task.cancel()
    }
    #expect(await gate.waitStarted())
    let early = await Self.waitFor(seen) { !$0.complete && $0.pages == [0] }
    let doc = try #require(early, "page 1 came from the tail, not from waiting out the body")
    #expect(gate.sentRest == false)
    #expect(doc.pdf.range(of: Data("PAGE-ONE".utf8)) != nil)
    #expect(doc.pdf.range(of: Data("PAGE-TWO".utf8)) == nil)
    gate.allow()
    try await task.value
  }

  @Test func reopeningAFinishedPaperDoesNotDownloadItAgain() async throws {
    let server = StubServer { _ in Reply(body: PaperPDFTests.pdf) }
    let loader = PaperPDFLoader(session: server.session)
    let url = server.base.appending(path: "pdf/again")
    let first = opened(try await events(loader, url))
    #expect(first.contains { $0.complete && $0.pdf == PaperPDFTests.pdf && $0.pages.isEmpty })
    let second = opened(try await events(loader, url))
    #expect(second.contains { $0.complete && $0.pdf == PaperPDFTests.pdf })
    _ = try await loader.data(for: url)
    #expect(server.requests.count == 1, "the session cache answered the reopen, including data(for:)")
  }

  private static func waitFor(
    _ seen: OSAllocatedUnfairLock<[PaperPDFPageDocument]>, seconds: Int = 2,
    _ match: @Sendable (PaperPDFPageDocument) -> Bool
  ) async -> PaperPDFPageDocument? {
    for _ in 0..<(seconds * 25) {
      if let doc = seen.withLock({ $0.first(where: match) }) { return doc }
      try? await Task.sleep(for: .milliseconds(40))
    }
    return nil
  }

  /// The pages seen so far, readable in a failure message.
  private static func described(_ seen: OSAllocatedUnfairLock<[PaperPDFPageDocument]>) -> String {
    seen.withLock { docs in
      docs.map { "pages \($0.pages) complete \($0.complete)" }.joined(separator: "; ")
    }
  }

  /// How `work` ended within `seconds`: finished, threw, or still running.
  private static func outcome(
    seconds: Int, _ work: @escaping @Sendable () async throws -> Void
  ) async -> String {
    await withTaskGroup(of: String.self) { group in
      group.addTask {
        do {
          try await work()
          return "finished"
        } catch {
          return "threw \(error)"
        }
      }
      group.addTask {
        try? await Task.sleep(for: .seconds(seconds))
        return "still running after \(seconds) s"
      }
      let first = await group.next() ?? "no outcome"
      group.cancelAll()
      return first
    }
  }
}

/// Holds the rest of a body until the test says so, on a GCD thread so the
/// URLSession delegate queue stays free for range requests.
final class SplitGate: @unchecked Sendable {
  private let started = DispatchSemaphore(value: 0)
  private let stopped = DispatchSemaphore(value: 0)
  private let proceed = DispatchSemaphore(value: 0)
  private let flags = OSAllocatedUnfairLock(initialState: (cancelled: false, rest: false))
  private let mains = OSAllocatedUnfairLock(initialState: 0)

  /// True for the first full-body request only. A second one would block on
  /// the same gate forever, so the stub answers it with an error the test
  /// reports by name instead of hanging.
  func claimMain() -> Bool {
    mains.withLock { count in
      count += 1
      return count == 1
    }
  }

  func markStarted() { started.signal() }
  func markStopped() { stopped.signal() }
  func markRest() { flags.withLock { $0.rest = true } }
  var sentRest: Bool { flags.withLock { $0.rest } }
  var wasCancelled: Bool { flags.withLock { $0.cancelled } }

  func allow() { proceed.signal() }
  func block() { proceed.wait() }

  func cancel() {
    flags.withLock { $0.cancelled = true }
    markStopped()
    allow()
  }

  func waitStarted(seconds: Double = 5) async -> Bool { await wait(started, seconds) }
  func waitStopped(seconds: Double = 5) async -> Bool { await wait(stopped, seconds) }

  private func wait(_ semaphore: DispatchSemaphore, _ seconds: Double) async -> Bool {
    let wait = Wait(semaphore, seconds)
    return await withCheckedContinuation { continuation in
      DispatchQueue.global().async { continuation.resume(returning: wait.result()) }
    }
  }

  private final class Wait: @unchecked Sendable {
    let semaphore: DispatchSemaphore
    let seconds: Double
    init(_ semaphore: DispatchSemaphore, _ seconds: Double) {
      self.semaphore = semaphore
      self.seconds = seconds
    }
    func result() -> Bool { semaphore.wait(timeout: .now() + seconds) == .success }
  }
}

/// Serves a PDF in two parts, and answers `Range` with 206 when asked.
final class SplitPDF: URLProtocol, @unchecked Sendable {
  private struct Script: Sendable {
    var body: Data
    var first: Int
    var ranges: Bool
    var gate: SplitGate
  }

  private final class Tail: @unchecked Sendable {
    let proto: URLProtocol
    let client: (any URLProtocolClient)?
    let rest: Data
    let gate: SplitGate
    init(proto: URLProtocol, client: (any URLProtocolClient)?, rest: Data, gate: SplitGate) {
      self.proto = proto
      self.client = client
      self.rest = rest
      self.gate = gate
    }
    func finish() {
      gate.block()
      if gate.wasCancelled {
        client?.urlProtocol(proto, didFailWithError: URLError(.cancelled))
        return
      }
      gate.markRest()
      if !rest.isEmpty { client?.urlProtocol(proto, didLoad: rest) }
      client?.urlProtocolDidFinishLoading(proto)
    }
  }

  private static let scripts = OSAllocatedUnfairLock(initialState: [String: Script]())
  private var gate: SplitGate?

  static func session() -> URLSession {
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [SplitPDF.self]
    config.urlCache = nil
    return URLSession(configuration: config)
  }

  @discardableResult
  static func register(body: Data, first: Int, ranges: Bool, gate: SplitGate) -> String {
    let host = "split-" + UUID().uuidString.lowercased() + ".stub"
    scripts.withLock { $0[host] = Script(body: body, first: first, ranges: ranges, gate: gate) }
    return host
  }

  override class func canInit(with request: URLRequest) -> Bool {
    guard let host = request.url?.host() else { return false }
    return scripts.withLock { $0[host] } != nil
  }

  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let host = url.host(), let script = Self.scripts.withLock({ $0[host] }) else {
      client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
      return
    }
    // A range answer must not take the gate. The body download is already
    // parked there, and a second waiter would never be released. It must not
    // own it either: URLSession calls stopLoading() on the range request when
    // it ends, and that would cancel the parked body download.
    if request.value(forHTTPHeaderField: "Range") != nil {
      if script.ranges, let range = Self.byteRange(request), range.lowerBound >= 0, range.upperBound <= script.body.count {
        let slice = script.body.subdata(in: range)
        let headers = [
          "Content-Type": "application/pdf",
          "Accept-Ranges": "bytes",
          "Content-Length": "\(slice.count)",
          "Content-Range": "bytes \(range.lowerBound)-\(range.upperBound - 1)/\(script.body.count)",
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: 206, httpVersion: "HTTP/1.1", headerFields: headers)
        else {
          client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
          return
        }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: slice)
        client?.urlProtocolDidFinishLoading(self)
      } else {
        client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
      }
      return
    }
    gate = script.gate
    guard script.gate.claimMain() else {
      // A second full-body request would wait on the gate the first one holds.
      client?.urlProtocol(self, didFailWithError: URLError(.resourceUnavailable))
      return
    }
    let headers = [
      "Content-Type": "application/pdf",
      "Accept-Ranges": script.ranges ? "bytes" : "none",
      "Content-Length": "\(script.body.count)",
    ]
    guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) else {
      client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
      return
    }
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    let first = min(max(script.first, 0), script.body.count)
    if first > 0 { client?.urlProtocol(self, didLoad: script.body.subdata(in: 0..<first)) }
    script.gate.markStarted()
    let tail = Tail(proto: self, client: client, rest: script.body.subdata(in: first..<script.body.count), gate: script.gate)
    DispatchQueue.global(qos: .userInitiated).async { tail.finish() }
  }

  override func stopLoading() { gate?.cancel() }

  private static func byteRange(_ request: URLRequest) -> Range<Int>? {
    guard let header = request.value(forHTTPHeaderField: "Range") else { return nil }
    let raw = header.lowercased().hasPrefix("bytes=") ? String(header.dropFirst(6)) : header
    let parts = raw.split(separator: "-", maxSplits: 1).map(String.init)
    guard parts.count == 2, let start = Int(parts[0]), let end = Int(parts[1]), end >= start else { return nil }
    return start..<(end + 1)
  }
}
