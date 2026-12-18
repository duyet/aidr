import Foundation

/// One link out of a model release, and the logo its pill wears. The logo comes from where the link
/// goes: AnyRouter's mark for AnyRouter, else the favicon of the site the link opens.
public struct ModelLink: Equatable, Sendable, Identifiable {
  public enum Kind: String, Sendable {
    case announcement, x, weights, api, anyrouter
  }

  public enum Logo: Equatable, Sendable {
    /// A mark in the app's asset catalog.
    case asset(String)
    /// The favicon of the site the link opens.
    case favicon(URL)
  }

  public var kind: Kind
  public var url: URL
  public var logo: Logo
  /// Who the logo stands for: "AnyRouter", the host's name or the lab (read by VoiceOver when the text does not say).
  public var logoName: String

  public var id: String { kind.rawValue }

  /// The pill's text. "AnyRouter" is a brand name: the same in both languages.
  public func title(_ lang: Lang) -> String {
    switch kind {
    case .announcement: lang == .vi ? "Bài công bố" : "Lab announcement"
    case .x: lang == .vi ? "Bài trên X" : "Post on X"
    case .weights: lang == .vi ? "Trọng số" : "Weights"
    case .api: lang == .vi ? "Trang API" : "API page"
    case .anyrouter: "AnyRouter"
    }
  }

  /// What VoiceOver reads for the whole pill: the text, then whose logo it wears when the text does not say.
  public func accessibilityLabel(_ lang: Lang) -> String {
    let title = title(lang)
    return title.caseInsensitiveCompare(logoName) == .orderedSame ? title : "\(title), \(logoName)"
  }
}

public enum ModelLinks {
  /// The favicon of a link's site. Same source as the website's source icons (`src/lib/source-icon.ts`,
  /// Google's favicon service), asked for 64 px so a 16 pt icon stays sharp at 3x. Nil for a URL with no host.
  public static func faviconURL(for url: URL) -> URL? {
    guard let host = url.host(percentEncoded: false)?.lowercased(), !host.isEmpty else { return nil }
    var parts = URLComponents(string: "https://www.google.com/s2/favicons")
    parts?.queryItems = [URLQueryItem(name: "domain", value: host), URLQueryItem(name: "sz", value: "64")]
    return parts?.url
  }

  /// The links of a release, one per kind, in the order the pills show: the lab's announcement,
  /// one X post, weights, API page, AnyRouter. A kind no model of the release has is left out.
  public static func links(for release: ModelRelease) -> [ModelLink] {
    let models = release.models
    let found: [(ModelLink.Kind, URL?)] = [
      (.announcement, models.lazy.compactMap(\.announcementURL).first),
      (.x, models.lazy.compactMap(\.xPostURL).first),
      (.weights, models.lazy.compactMap(\.weightsURL).first),
      (.api, models.lazy.compactMap(\.apiURL).first),
      (.anyrouter, models.lazy.compactMap(\.anyrouterURL).first),
    ]
    return found.compactMap { kind, url in
      guard let url else { return nil }
      if kind == .anyrouter { return ModelLink(kind: kind, url: url, logo: .asset("mark-anyrouter"), logoName: "AnyRouter") }
      let name = kind == .x
        ? "X"
        : (TodayFormat.host(url.absoluteString).flatMap(SourceMarks.entry(for:))?.name ?? release.org)
      guard let favicon = faviconURL(for: url) else { return nil }
      return ModelLink(kind: kind, url: url, logo: .favicon(favicon), logoName: name)
    }
  }
}
