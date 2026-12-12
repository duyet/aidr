import Foundation

public struct BriefVideo: Equatable, Sendable {
  public var id: String
  public var isShort: Bool
  public var title: String?
  public var date: String

  public init(id: String, isShort: Bool, title: String? = nil, date: String = "") {
    self.id = id
    self.isShort = isShort
    self.title = title
    self.date = date
  }

  public var watchURL: URL {
    URL(string: isShort ? "https://www.youtube.com/shorts/\(id)" : "https://www.youtube.com/watch?v=\(id)")!
  }

  public var posterURL: URL { URL(string: "https://i.ytimg.com/vi/\(id)/hqdefault.jpg")! }

  public var verticalPosterURL: URL { URL(string: "https://i.ytimg.com/vi/\(id)/oar2.jpg")! }

  public var posterURLs: [URL] { isShort ? [verticalPosterURL, posterURL] : [posterURL] }

  public static func isYoutubeId(_ value: String) -> Bool {
    value.count == 11 && value.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
  }

  public static func parse(markdown: String) -> BriefVideo? {
    var inSection = false
    var title: String?
    var long: String?
    var short: String?
    for raw in markdown.split(separator: "\n", omittingEmptySubsequences: false) {
      let line = raw.trimmingCharacters(in: .whitespaces)
      if line.hasPrefix("## ") {
        if inSection { break }
        inSection = line == "## Video"
        continue
      }
      guard inSection, !line.isEmpty else { continue }
      if line.hasPrefix("- YouTube Shorts:") {
        short = id(fromLink: String(line.dropFirst("- YouTube Shorts:".count)))
      } else if line.hasPrefix("- YouTube:") {
        long = id(fromLink: String(line.dropFirst("- YouTube:".count)))
      } else if !line.hasPrefix("-"), title == nil {
        title = unescape(line)
      }
    }
    if let short { return BriefVideo(id: short, isShort: true, title: title) }
    if let long { return BriefVideo(id: long, isShort: false, title: title) }
    return nil
  }

  static func id(fromLink link: String) -> String? {
    guard let components = URLComponents(string: link.trimmingCharacters(in: .whitespaces)),
      components.scheme == "https", ["www.youtube.com", "youtube.com"].contains(components.host ?? "")
    else { return nil }
    let parts = components.path.split(separator: "/").map(String.init)
    let candidate: String?
    if parts.count == 2, parts[0] == "shorts" {
      candidate = parts[1]
    } else if parts == ["watch"] {
      candidate = components.queryItems?.first { $0.name == "v" }?.value
    } else {
      candidate = nil
    }
    return candidate.flatMap { isYoutubeId($0) ? $0 : nil }
  }

  static func unescape(_ text: String) -> String {
    text.replacingOccurrences(of: #"\\([!-/:-@\[-`{-~])"#, with: "$1", options: .regularExpression)
  }
}

extension ContentClient {
  public func dayVideo(date: String, lang: Lang) async throws -> BriefVideo? {
    guard date.count == 10, date.allSatisfy({ $0.isASCII && ($0.isNumber || $0 == "-") }) else { return nil }
    guard let fetched = try await load(.day(date, lang)), let text = String(data: fetched.data, encoding: .utf8)
    else { return nil }
    guard var video = BriefVideo.parse(markdown: text) else { return nil }
    video.date = date
    return video
  }
}
