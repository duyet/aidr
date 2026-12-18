import Foundation
import os

/// Where a paper's PDF lives. Only arXiv is derived: its abstract page and its
/// PDF share one id. Any other host has no PDF address we can know, so it
/// gets none and the reader falls back to the paper's own page.
public enum PaperPDF {
  /// "2412.20138", "2412.20138v2", "cs.AI/0112017", "hep-th/9901001v1".
  private static let arxivID = #"^([0-9]{4}\.[0-9]{4,5}|[a-z]+(-[a-z]+)*(\.[A-Za-z]{2})?/[0-9]{7})(v[0-9]+)?$"#

  /// https://arxiv.org/pdf/<id> for an arXiv abstract or PDF link, else nil.
  public static func url(for paperURL: URL?) -> URL? {
    guard let paperURL, let scheme = paperURL.scheme?.lowercased(), scheme == "https" || scheme == "http",
      let host = paperURL.host()?.lowercased(), host == "arxiv.org" || host == "www.arxiv.org"
    else { return nil }
    let parts = paperURL.path().split(separator: "/", omittingEmptySubsequences: true).map(String.init)
    guard parts.count >= 2, parts[0] == "abs" || parts[0] == "pdf" else { return nil }
    var id = parts.dropFirst().joined(separator: "/")
    if parts[0] == "pdf", id.hasSuffix(".pdf") { id.removeLast(4) }
    guard id.range(of: arxivID, options: .regularExpression) != nil else { return nil }
    return URL(string: "https://arxiv.org/pdf/\(id)")
  }
}

extension PaperOfDay {
  /// The in-app reader's address; nil for a paper that is not on arXiv.
  public var pdfURL: URL? { PaperPDF.url(for: paperURL) }
}

extension PaperListing {
  public var pdfURL: URL? { PaperPDF.url(for: paperURL) }
}

/// Downloads paper PDFs and keeps the last few for the session, so a paper
/// the reader closed opens again with no network.
public actor PaperPDFLoader {
  public static let shared = PaperPDFLoader()
  public static let maxBytes = 64 * 1024 * 1024
  public static let kept = 4

  public enum Failure: Error, Equatable, Sendable {
    /// No answer: offline, timed out or the connection dropped.
    case network
    /// The server answered with something other than 200.
    case server(Int)
    /// A 200 that is not a PDF, such as an HTML error page.
    case notPDF
    case tooLarge
  }

  let session: URLSession
  var cache: [URL: Data] = [:]
  private var recent: [URL] = []

  public init(session: URLSession = .shared) {
    self.session = session
  }

  public func cached(_ url: URL) -> Data? { cache[url] }

  /// The PDF bytes, from the session cache or the network. `progress` gets
  /// 0...1 while the size is known and nil while it is not.
  public func data(for url: URL, progress: @escaping @Sendable (Double?) -> Void = { _ in }) async throws -> Data {
    if let hit = cache[url] {
      touch(url)
      return hit
    }
    var request = URLRequest(url: url)
    request.setValue("application/pdf", forHTTPHeaderField: "Accept")
    request.timeoutInterval = 30
    let reply: (body: Data, status: Int)
    do {
      reply = try await PDFDownload.run(request, in: session, cap: Self.maxBytes, progress: progress)
    } catch let failure as Failure {
      throw failure
    } catch {
      if (error as? URLError)?.code == .cancelled || Task.isCancelled { throw CancellationError() }
      throw Failure.network
    }
    guard reply.status == 200 else { throw Failure.server(reply.status) }
    guard Self.isPDF(reply.body) else { throw Failure.notPDF }
    cache[url] = reply.body
    touch(url)
    return reply.body
  }

  /// Pages as they become readable, then the whole file. `focus` is the paper
  /// page on screen (0-based); that page is built before the next one is
  /// fetched. A cached file is the whole PDF and does not touch the network.
  /// `limit` cannot raise the 64 MB cap.
  public func read(
    _ url: URL, limit: Int? = nil, focus: @escaping @Sendable () -> Int = { 0 }
  ) -> AsyncThrowingStream<PaperPDFEvent, Error> {
    let cap = min(max(limit ?? Self.maxBytes, 1), Self.maxBytes)
    return AsyncThrowingStream { continuation in
      let task = Task {
        do {
          try await self.stream(url, cap: cap, focus: focus) { continuation.yield($0) }
          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }
      continuation.onTermination = { @Sendable reason in
        if case .cancelled = reason { task.cancel() }
      }
    }
  }

  func touch(_ url: URL) {
    recent.removeAll { $0 == url }
    recent.append(url)
    while recent.count > Self.kept {
      cache[recent.removeFirst()] = nil
    }
  }

  static func isPDF(_ data: Data) -> Bool {
    data.prefix(1024).range(of: Data("%PDF-".utf8)) != nil
  }

  private final class PDFDownload: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private struct State {
      var data = Data()
      var tooLarge = false
      var continuation: CheckedContinuation<(Data, Int), Error>?
    }

    private let cap: Int
    private let progress: @Sendable (Double?) -> Void
    private let state = OSAllocatedUnfairLock(initialState: State())

    private init(cap: Int, progress: @escaping @Sendable (Double?) -> Void) {
      self.cap = cap
      self.progress = progress
    }

    static func run(
      _ request: URLRequest, in session: URLSession, cap: Int, progress: @escaping @Sendable (Double?) -> Void
    ) async throws -> (Data, Int) {
      let download = PDFDownload(cap: cap, progress: progress)
      let task = session.dataTask(with: request)
      task.delegate = download
      return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { continuation in
          download.state.withLock { $0.continuation = continuation }
          task.resume()
        }
      } onCancel: {
        task.cancel()
      }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
      let announced = dataTask.response?.expectedContentLength ?? -1
      let cap = cap
      let (count, over) = state.withLock { state -> (Int, Bool) in
        if state.tooLarge { return (state.data.count, false) }
        if state.data.isEmpty, announced > 0 {
          if announced > Int64(cap) {
            state.tooLarge = true
            return (0, true)
          }
          state.data.reserveCapacity(Int(announced))
        }
        state.data.append(data)
        state.tooLarge = state.data.count > cap
        return (state.data.count, state.tooLarge)
      }
      if over {
        dataTask.cancel()
      } else {
        progress(announced > 0 ? min(1, Double(count) / Double(announced)) : nil)
      }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
      let (continuation, data, tooLarge) = state.withLock { state in
        defer { state.continuation = nil }
        return (state.continuation, state.data, state.tooLarge)
      }
      if tooLarge {
        continuation?.resume(throwing: Failure.tooLarge)
      } else if let error {
        continuation?.resume(throwing: error)
      } else if let response = task.response as? HTTPURLResponse {
        continuation?.resume(returning: (data, response.statusCode))
      } else {
        continuation?.resume(throwing: URLError(.badServerResponse))
      }
    }
  }
}

/// A paper offered under the one the reader is on.
public enum MorePaper: Equatable, Identifiable, Sendable {
  case listing(PaperListing)
  case pick(PaperOfDay)

  public var id: String {
    switch self {
    case .listing(let paper): "listing-\(paper.paperId)"
    case .pick(let paper): "pick-\(paper.date)"
    }
  }
}

extension PapersPage {
  /// Papers to read next, so a paper with no news or models never ends the
  /// screen: the catalog papers of the same day first, then the trending
  /// list, the other recent ones and last the paper-of-the-day picks. The
  /// paper itself is left out and nothing repeats.
  public func more(than paper: PaperListing, limit: Int = 6) -> [MorePaper] {
    let trending = catalog?.trending ?? []
    let recent = catalog?.recent ?? []
    var seen: Set<String> = [paper.paperId]
    var out: [MorePaper] = []
    for candidate in (trending + recent).filter({ $0.listedOn == paper.listedOn }) + trending + recent {
      guard out.count < limit, seen.insert(candidate.paperId).inserted else { continue }
      out.append(.listing(candidate))
    }
    for pick in papers {
      guard out.count < limit else { break }
      if let id = pick.paperId, !seen.insert(id).inserted { continue }
      out.append(.pick(pick))
    }
    return out
  }
}
