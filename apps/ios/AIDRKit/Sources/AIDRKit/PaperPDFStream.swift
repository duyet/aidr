import Foundation
import os

/// The mutable state of one streamed download. Every access runs on the
/// loader actor, so the unchecked box is safe and lets the nested helpers
/// and the async loop share it under Swift 6's strict concurrency.
private final class PaperPDFStreamState: @unchecked Sendable {
  var knownLength: Int?
  var hintedLength: Int?
  var rangesEnabled = false
  var excerptsUnavailable = false
  var yielded: Set<Int> = []
  var paperCount: Int?
  var sawHead = false
  var sentProgress = false
  var lastProgress: Double?
}

extension PaperPDFLoader {
  /// Streams the body to a temp file and yields a rebuilt page as soon as the
  /// bytes for it are in hand. A linearized prefix is enough for page 1. Anything
  /// else needs the trailer, which is at the end, so that tail and the page's
  /// objects are fetched by range while the download continues. A range that is
  /// not a 206 is thrown away and the reader waits for the whole file. The bytes
  /// yielded are always a complete PDF, never a cut-off download.
  func stream(
    _ url: URL, cap: Int, focus: @escaping @Sendable () -> Int, yield: @escaping @Sendable (PaperPDFEvent) -> Void
  ) async throws {
    if let hit = cache[url] {
      touch(url)
      yield(.progress(1))
      yield(.opened(PaperPDFPageDocument(pdf: hit, pageCount: 0, pages: [], complete: true)))
      return
    }

    let store = try PaperPDFStore(cap: cap)
    defer { store.delete() }
    var request = URLRequest(url: url)
    request.setValue("application/pdf", forHTTPHeaderField: "Accept")
    request.timeoutInterval = 30
    let (notes, continuation) = AsyncThrowingStream<Void, Error>.makeStream()
    let pull = PDFPull(cap: cap, store: store, continuation: continuation)
    let task = session.dataTask(with: request)
    // The session has no delegate of its own; this task's pull receives its
    // data and completion. Without it the stream never yields or finishes.
    task.delegate = pull
    pull.attach(task)
    continuation.onTermination = { @Sendable _ in task.cancel() }
    task.resume()

    let state = PaperPDFStreamState()

    func lengthNow() -> Int? { state.knownLength ?? state.hintedLength }

    func sendProgress() {
      let fraction: Double? = state.knownLength.flatMap { length in
        length > 0 ? min(1, Double(store.sequential) / Double(length)) : nil
      }
      if state.sentProgress, fraction == state.lastProgress { return }
      state.sentProgress = true
      state.lastProgress = fraction
      yield(.progress(fraction))
    }

    func noteHead() throws {
      guard !state.sawHead, let head = pull.head else { return }
      state.sawHead = true
      guard head.status == 200 else { throw Failure.server(head.status) }
      state.knownLength = head.length
      state.rangesEnabled = head.acceptRanges
    }

    func noteHint() throws {
      guard state.hintedLength == nil, let prefix = store.prefix(min(store.sequential, 8192)),
        let hint = PaperPDFPages.linearHint(in: prefix)
      else { return }
      if state.knownLength == nil, hint.fileLength > cap { throw Failure.tooLarge }
      state.hintedLength = hint.fileLength
      state.paperCount = max(state.paperCount ?? 0, hint.pageCount)
    }

    func validatePrefix() throws {
      guard store.sequential >= 1024 else { return }
      guard let sample = store.prefix(1024), Self.isPDF(sample) else { throw Failure.notPDF }
    }

    func wholeFileIsHere() -> Bool {
      guard let length = state.knownLength else { return false }
      return store.sequential >= length
    }

    func resolve(_ page: Int) async throws -> PaperPDFPageDocument? {
      if let count = state.paperCount, page >= count { return nil }
      if wholeFileIsHere() { return nil }
      if page == 0, let length = lengthNow(),
        let doc = PaperPDFPages.pageOne(received: store.sequential, fileLength: length, read: { store.read($0) })
      {
        state.paperCount = max(state.paperCount ?? 0, doc.pageCount)
        return doc
      }
      if state.excerptsUnavailable || !state.rangesEnabled { return nil }
      guard let length = lengthNow(), length > 0, length <= cap else { return nil }
      var round = 0
      while round < 8 {
        round += 1
        switch PaperPDFPages.assemble(length: length, read: { store.read($0) }, pages: [page]) {
        case .document(let doc):
          state.paperCount = max(state.paperCount ?? 0, doc.pageCount)
          return doc.pages.contains(page) ? doc : nil
        case .unsupported:
          if page == 0 { state.excerptsUnavailable = true }
          return nil
        case .missing(let ranges):
          let need = PaperPDFPages.coalesce(ranges, gap: 4096, limit: length).filter { !store.covers($0) }
          if need.isEmpty { return nil }
          for range in need {
            guard let data = try await pullRange(url, range, cap: cap) else {
              state.rangesEnabled = false
              return nil
            }
            try store.write(data, at: range.lowerBound)
          }
        }
      }
      return nil
    }

    func offer(_ page: Int) async throws -> Bool {
      if state.yielded.contains(page) { return true }
      guard let doc = try await resolve(page) else { return false }
      yield(.opened(doc))
      state.yielded.insert(page)
      state.paperCount = max(state.paperCount ?? 0, doc.pageCount)
      return true
    }

    func publish() async throws {
      try noteHead()
      try validatePrefix()
      try noteHint()
      sendProgress()
      if wholeFileIsHere() { return }
      let page = max(0, focus())
      guard try await offer(page) else { return }
      let next = page + 1
      guard next < (state.paperCount ?? Int.max) else { return }
      _ = try await offer(next)
    }

    do {
      for try await _ in notes {
        try Task.checkCancellation()
        try await publish()
      }
    } catch {
      task.cancel()
      throw error
    }
    // Cancellation ends the loop above without throwing, on a partial body.
    try Task.checkCancellation()

    try noteHead()
    guard state.sawHead else { throw Failure.network }
    let body = store.bytes()
    if let length = state.knownLength, body.count < length { throw Failure.network }
    guard Self.isPDF(body) else { throw Failure.notPDF }
    guard body.count <= cap else { throw Failure.tooLarge }
    cache[url] = body
    touch(url)
    yield(.progress(1))
    yield(.opened(PaperPDFPageDocument(pdf: body, pageCount: 0, pages: [], complete: true)))
  }

  /// A 206 whose body is exactly `range`. Anything else means this host is not
  /// serving ranges, and the caller falls back to the download already running.
  /// A Content-Range total past the cap still fails the open: the file is too big.
  private func pullRange(_ url: URL, _ range: Range<Int>, cap: Int) async throws -> Data? {
    var request = URLRequest(url: url)
    request.setValue("bytes=\(range.lowerBound)-\(range.upperBound - 1)", forHTTPHeaderField: "Range")
    request.setValue("application/pdf", forHTTPHeaderField: "Accept")
    request.timeoutInterval = 30
    let reply: (head: PDFPull.Head, body: Data)
    do {
      reply = try await PDFPull.collect(request, session: session, cap: range.count)
    } catch is CancellationError {
      throw CancellationError()
    } catch is Failure {
      return nil
    } catch {
      if Task.isCancelled { throw CancellationError() }
      return nil
    }
    if let total = reply.head.total, total > cap { throw Failure.tooLarge }
    guard reply.head.status == 206, reply.body.count == range.count else { return nil }
    return reply.body
  }
}

/// The download's delegate. The body is written to `store` (the main GET) or
/// kept in memory (a small range). Either way the caller hears a pulse per
/// chunk and the final error, and never a partial file presented as success.
private final class PDFPull: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  struct Head: Sendable {
    var status: Int
    var length: Int?
    var acceptRanges: Bool
    var total: Int?
  }

  private let cap: Int
  private let store: PaperPDFStore?
  private let continuation: AsyncThrowingStream<Void, Error>.Continuation
  private let headBox = OSAllocatedUnfairLock<Head?>(initialState: nil)
  private let buffer = OSAllocatedUnfairLock(initialState: Data())
  private let received = OSAllocatedUnfairLock(initialState: 0)
  private let settled = OSAllocatedUnfairLock(initialState: false)
  private let taskBox = OSAllocatedUnfairLock<URLSessionTask?>(initialState: nil)

  init(cap: Int, store: PaperPDFStore?, continuation: AsyncThrowingStream<Void, Error>.Continuation) {
    self.cap = cap
    self.store = store
    self.continuation = continuation
  }

  var head: Head? { headBox.withLock { $0 } }
  var body: Data { buffer.withLock { $0 } }

  func attach(_ task: URLSessionTask) { taskBox.withLock { $0 = task } }

  static func collect(
    _ request: URLRequest, session: URLSession, cap: Int
  ) async throws -> (head: Head, body: Data) {
    let (notes, continuation) = AsyncThrowingStream<Void, Error>.makeStream()
    let pull = PDFPull(cap: cap, store: nil, continuation: continuation)
    let task = session.dataTask(with: request)
    task.delegate = pull
    pull.attach(task)
    continuation.onTermination = { @Sendable _ in task.cancel() }
    task.resume()
    for try await _ in notes {}
    guard let head = pull.head else { throw PaperPDFLoader.Failure.network }
    return (head, pull.body)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    if !note(dataTask.response) {
      dataTask.cancel()
      return
    }
    let count = received.withLock { value -> Int in
      value += data.count
      return value
    }
    if count > cap {
      finish(.failure(PaperPDFLoader.Failure.tooLarge))
      dataTask.cancel()
      return
    }
    if let store {
      do {
        try store.append(data)
      } catch {
        finish(.failure(error))
        dataTask.cancel()
        return
      }
    } else {
      buffer.withLock { $0.append(data) }
    }
    continuation.yield(())
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    if error == nil { _ = note(task.response) }
    if let error {
      if (error as? URLError)?.code == .cancelled {
        finish(.failure(CancellationError()))
      } else {
        finish(.failure(PaperPDFLoader.Failure.network))
      }
      return
    }
    if head == nil {
      finish(.failure(PaperPDFLoader.Failure.network))
      return
    }
    finish(.success(()))
  }

  /// False when the response already failed the transfer (the body is too big).
  private func note(_ response: URLResponse?) -> Bool {
    guard let http = response as? HTTPURLResponse else { return true }
    let created: Result<Head, Error>? = headBox.withLock { existing in
      if existing != nil { return nil }
      return Self.makeHead(http, cap: cap)
    }
    guard let created else { return !settled.withLock { $0 } }
    switch created {
    case .success(let head):
      headBox.withLock { if $0 == nil { $0 = head } }
      continuation.yield(())
      return true
    case .failure(let error):
      finish(.failure(error))
      return false
    }
  }

  private func finish(_ result: Result<Void, Error>) {
    let first = settled.withLock { done -> Bool in
      if done { return false }
      done = true
      return true
    }
    guard first else { return }
    switch result {
    case .success:
      continuation.finish()
    case .failure(let error):
      continuation.finish(throwing: error)
    }
  }

  private static func makeHead(_ http: HTTPURLResponse, cap: Int) -> Result<Head, Error> {
    let headerLength = header(http, "Content-Length").flatMap { Int64($0.trimmingCharacters(in: .whitespaces)) }
    let length = http.expectedContentLength >= 0 ? http.expectedContentLength : (headerLength ?? -1)
    if length > Int64(cap) { return .failure(PaperPDFLoader.Failure.tooLarge) }
    let announced: Int? = length >= 0 ? Int(length) : nil
    let ranges = header(http, "Accept-Ranges")?.range(of: "bytes", options: .caseInsensitive) != nil
    return .success(
      Head(status: http.statusCode, length: announced, acceptRanges: ranges, total: contentRangeTotal(header(http, "Content-Range")))
    )
  }

  private static func header(_ response: HTTPURLResponse, _ name: String) -> String? {
    let target = name.lowercased()
    for (key, value) in response.allHeaderFields {
      guard String(describing: key).lowercased() == target else { continue }
      if let text = value as? String { return text }
      return String(describing: value)
    }
    return nil
  }

  private static func contentRangeTotal(_ header: String?) -> Int? {
    guard let header, let slash = header.lastIndex(of: "/") else { return nil }
    let raw = header[header.index(after: slash)...].trimmingCharacters(in: .whitespaces)
    guard raw != "*" else { return nil }
    return Int(raw)
  }
}

/// The file so far, plus which spans were actually written. A hole reads back
/// as zeroes from the disk, which would look like a PDF object, so a read of
/// any byte that has not arrived yet is nil instead.
private final class PaperPDFStore: @unchecked Sendable {
  let cap: Int
  private let url: URL
  private let handle: FileHandle
  private let state = OSAllocatedUnfairLock(initialState: State())

  private struct State {
    var sequential = 0
    var filled: [Range<Int>] = []
  }

  init(cap: Int) throws {
    self.cap = cap
    url = FileManager.default.temporaryDirectory.appendingPathComponent("aidr-pdf-\(UUID().uuidString)")
    guard FileManager.default.createFile(atPath: url.path, contents: nil) else { throw PaperPDFLoader.Failure.network }
    do {
      handle = try FileHandle(forUpdating: url)
    } catch {
      try? FileManager.default.removeItem(at: url)
      throw PaperPDFLoader.Failure.network
    }
  }

  func delete() {
    try? handle.close()
    try? FileManager.default.removeItem(at: url)
  }

  var sequential: Int { state.withLock { $0.sequential } }

  func covers(_ range: Range<Int>) -> Bool {
    state.withLock { state in
      state.filled.contains { $0.lowerBound <= range.lowerBound && $0.upperBound >= range.upperBound }
    }
  }

  func append(_ data: Data) throws {
    let start = sequential
    if data.isEmpty { return }
    if start > cap || data.count > cap - start { throw PaperPDFLoader.Failure.tooLarge }
    try write(data, at: start)
    state.withLock { $0.sequential += data.count }
  }

  func write(_ data: Data, at offset: Int) throws {
    if data.isEmpty { return }
    if offset < 0 || offset > cap || data.count > cap - offset { throw PaperPDFLoader.Failure.tooLarge }
    do {
      try state.withLock { _ in
        try handle.seek(toOffset: UInt64(offset))
        try handle.write(contentsOf: data)
      }
    } catch let failure as PaperPDFLoader.Failure {
      throw failure
    } catch {
      throw PaperPDFLoader.Failure.network
    }
    state.withLock { state in
      state.filled = PaperPDFPages.coalesce(state.filled + [offset..<offset + data.count], gap: 0, limit: cap + 1)
    }
  }

  func read(_ range: Range<Int>) -> Data? {
    guard range.lowerBound >= 0, range.upperBound >= range.lowerBound, covers(range) else { return nil }
    do {
      return try state.withLock { _ in
        try handle.seek(toOffset: UInt64(range.lowerBound))
        let data = try handle.read(upToCount: range.count)
        guard data?.count == range.count else { return nil }
        return data
      }
    } catch {
      return nil
    }
  }

  func prefix(_ count: Int) -> Data? {
    guard count >= 0, count <= sequential else { return nil }
    return read(0..<count)
  }

  func bytes() -> Data { read(0..<sequential) ?? Data() }
}
