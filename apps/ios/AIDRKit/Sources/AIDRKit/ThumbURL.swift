import Foundation

/// List thumbnails go through the site's /api/thumb, like the web: the server
/// shrinks the picture to a 144-pixel square WebP and the publisher never
/// sees the reader's address. `image` must be one of the story's own images;
/// the server answers 404 for any other. When the server cannot shrink a
/// picture (publisher down, not an image) it answers a 302 to the publisher's
/// own URL, so then the publisher does see the address, as it does for the
/// full-size pictures.
public enum ThumbURL {
  public static func url(base: URL = APIClient.production, itemId: String, image: String?) -> URL? {
    guard let image, !image.isEmpty, !itemId.isEmpty else { return nil }
    let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
    guard let encoded = image.addingPercentEncoding(withAllowedCharacters: allowed),
      var components = URLComponents(url: base.appending(path: "api/thumb/\(itemId)"), resolvingAgainstBaseURL: false)
    else { return nil }
    components.percentEncodedQuery = "u=" + encoded
    return components.url
  }

  /// The thumbnail of each digest row, by rank. A bullet's own picture
  /// belongs to `imageItemId`, else to the first story it cites.
  public static func digest(_ feed: Feed, lang: Lang, base: URL = APIClient.production) -> [Int: URL] {
    let items = feed.itemsById
    var out: [Int: URL] = [:]
    for (index, bullet) in Digest.bullets(feed.tldr, lang: lang).enumerated() {
      let primary = bullet.itemIds.first
      let image = bullet.imageUrl ?? primary.flatMap { items[$0]?.imageUrl }
      let owner = bullet.imageUrl != nil ? (bullet.imageItemId ?? primary) : primary
      if let owner, let thumb = url(base: base, itemId: owner, image: image) { out[index + 1] = thumb }
    }
    return out
  }
}
