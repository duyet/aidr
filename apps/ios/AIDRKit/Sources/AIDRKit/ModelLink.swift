import Foundation

/// One link out of a model release, and the logo its pill wears. The logo comes from where the link
/// goes: AnyRouter's mark for AnyRouter, a bundled source mark when the host has one (Hugging Face, GitHub,
/// OpenAI ...), else the lab's own logo, which the view draws as a letter tile when the lab has none.
public struct ModelLink: Equatable, Sendable, Identifiable {
  public enum Kind: String, Sendable {
    case announcement, weights, api, anyrouter
  }

  public enum Logo: Equatable, Sendable {
    /// A mark in the app's asset catalog.
    case asset(String)
    /// The lab's logo (`ProviderMark`): its picture, or a letter tile.
    case lab
  }

  public var kind: Kind
  public var url: URL
  public var logo: Logo
  /// Who the logo stands for: "AnyRouter", the host's name or the lab.
  public var logoName: String

  public var id: String { kind.rawValue }

  /// The pill's text. "AnyRouter" is a brand name: the same in both languages.
  public func title(_ lang: Lang) -> String {
    switch kind {
    case .announcement: lang == .vi ? "Bài công bố" : "Official post"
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
  /// The links of a release, one per kind, in the order the pills show: official post, weights, API page, AnyRouter.
  /// A kind no model of the release has is left out.
  public static func links(for release: ModelRelease) -> [ModelLink] {
    let models = release.models
    let found: [(ModelLink.Kind, URL?)] = [
      (.announcement, models.lazy.compactMap(\.announcementURL).first),
      (.weights, models.lazy.compactMap(\.weightsURL).first),
      (.api, models.lazy.compactMap(\.apiURL).first),
      (.anyrouter, models.lazy.compactMap(\.anyrouterURL).first),
    ]
    return found.compactMap { kind, url in
      guard let url else { return nil }
      if kind == .anyrouter { return ModelLink(kind: kind, url: url, logo: .asset("mark-anyrouter"), logoName: "AnyRouter") }
      if let mark = SourceMarks.mark(url: url.absoluteString), let asset = mark.asset {
        return ModelLink(kind: kind, url: url, logo: .asset(asset), logoName: mark.name)
      }
      return ModelLink(kind: kind, url: url, logo: .lab, logoName: release.org)
    }
  }
}
