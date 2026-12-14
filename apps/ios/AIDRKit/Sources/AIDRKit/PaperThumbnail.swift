import Foundation

/// What a paper wears where there is room for a picture: the address the API
/// gives, or the tile that stands in for it. The server gives a path on its own
/// proxy (/api/paper-thumb/...), never arxiv.org, so a reader's phone never
/// calls the publisher.
public enum PaperThumbnail {
  /// The picture's address, or nil when the paper has none. A relative path is
  /// resolved against the server; anything that is not https on that server's
  /// proxy path is refused, so a stray publisher address is never loaded.
  public static func url(_ raw: String?, base: URL = APIClient.production) -> URL? {
    guard let raw, !raw.isEmpty, let url = URL(string: raw, relativeTo: base)?.absoluteURL,
      url.scheme?.lowercased() == "https", url.host() == base.host(),
      url.path().hasPrefix("/api/paper-thumb/")
    else { return nil }
    return url
  }

  /// The letters on the tile: the first letter of the title's first two words.
  public static func initials(_ title: String) -> String {
    let words = title
      .map { $0.isLetter || $0.isNumber || $0 == "-" ? $0 : " " }
      .split(whereSeparator: { $0 == " " || $0 == "-" })
      .filter { word in word.contains { $0.isLetter || $0.isNumber } }
    let letters = words.prefix(2).compactMap { $0.first }
    return letters.isEmpty ? "?" : String(letters).uppercased()
  }

  /// The tile's color: the paper's id hashed onto the topic palette, so the
  /// same paper always gets the same one, and the web draws the same.
  public static func tileColor(paperId: String?) -> TopicColor {
    Topic.color(forTag: paperId ?? "paper")
  }
}
