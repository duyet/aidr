import Foundation

/// The logo of every entity tag (a lab, company, model or product), from one
/// small cacheable document, `/api/tag-logos`. The web builds the same map from
/// the tag vocabulary, so aliases (`open-ai`, `deepmind`) are already keys.
/// A tag that is not a known entity has no entry and shows as text only.
public struct TagLogos: Sendable, Equatable {
  public static let empty = TagLogos(urls: [:])

  public let urls: [String: URL]

  public init(urls: [String: URL]) {
    self.urls = urls
  }

  private struct Body: Decodable {
    let logos: [String: String]
  }

  public static func decode(_ data: Data) throws -> TagLogos {
    let body = try JSONDecoder().decode(Body.self, from: data)
    return TagLogos(urls: body.logos.compactMapValues { raw in
      guard let url = URL(string: raw), url.scheme == "https" else { return nil }
      return url
    })
  }

  /// The slug a tag folds to: the same rule as `facetKey` on the web.
  static func key(_ tag: String) -> String {
    var out = ""
    var pendingDash = false
    for scalar in tag.lowercased().unicodeScalars {
      if scalar.isASCII, scalar.properties.isAlphabetic || ("0"..."9").contains(Character(scalar)) || scalar == "-" {
        if pendingDash, !out.isEmpty, !out.hasSuffix("-") { out.append("-") }
        pendingDash = false
        out.unicodeScalars.append(scalar)
      } else if scalar == " " || scalar == "_" || scalar == "." || scalar == "/" {
        pendingDash = true
      }
    }
    return out.trimmingCharacters(in: CharacterSet(charactersIn: "-"))
  }

  public func url(for tag: String) -> URL? {
    urls[Self.key(tag)]
  }
}

extension APIClient {
  public func tagLogos() async throws -> TagLogos {
    try TagLogos.decode(await get("api/tag-logos"))
  }
}

/// Loads the logo map once per launch. A failure leaves tags as text and is retried by the next caller.
public actor TagLogoStore {
  public static let shared = TagLogoStore()

  private var loaded: TagLogos?
  private var inFlight: Task<TagLogos?, Never>?

  public init() {}

  public func logos(using api: APIClient = APIClient()) async -> TagLogos {
    if let loaded { return loaded }
    let task = inFlight ?? Task { try? await api.tagLogos() }
    inFlight = task
    let result = await task.value
    inFlight = nil
    if let result { loaded = result }
    return result ?? .empty
  }
}
