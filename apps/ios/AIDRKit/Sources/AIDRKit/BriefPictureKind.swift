import CoreGraphics
import Foundation

/// How a Feed story page uses its picture.
///
/// A photo runs under the status bar for about half the page and melts into the
/// page color. Anything else (a link card, a screenshot, a small or odd-shaped
/// picture) is a card at its own shape, so its text is never cropped into giant
/// letters.
public enum BriefPictureKind: Equatable, Sendable {
  case photo
  case card

  /// Width over height a photo may have: from a tall portrait to a wide shot.
  public static let photoAspects: ClosedRange<CGFloat> = 0.6...1.6
  /// A photo needs this many pixels across, or it blurs when it fills the screen.
  public static let photoMinPixelWidth = 900
  /// The card's shape never goes wider than a link card (1.91:1) or taller than 4:5.
  public static let cardAspects: ClosedRange<CGFloat> = (4.0 / 5.0)...1.91

  public static func of(aspect: CGFloat, pixelWidth: Int) -> BriefPictureKind {
    photoAspects.contains(aspect) && pixelWidth >= photoMinPixelWidth ? .photo : .card
  }

  /// The card's width over height for a picture of `aspect`.
  public static func cardAspect(for aspect: CGFloat) -> CGFloat {
    guard aspect.isFinite, aspect > 0 else { return cardAspects.upperBound * 0.93 }
    return min(max(aspect, cardAspects.lowerBound), cardAspects.upperBound)
  }
}

extension BriefStory {
  /// "Regulation · theverge.com · 22h": the line over a story page. The
  /// category reads in the reader's language; a part the story lacks is left out.
  public func meta(lang: Lang, now: Date) -> String {
    var parts: [String] = []
    if let category = row.category, !category.isEmpty, lang == .en || Topic.isKnownCategory(category) {
      parts.append(Topic.label(category, lang: lang))
    }
    if let host { parts.append(host) }
    if let publishedAt { parts.append(TodayFormat.ago(publishedAt, now: now, lang: lang, short: true)) }
    return parts.joined(separator: " · ")
  }

  /// "theverge.com", the picture's own host, for the credit under it.
  public var imageHost: String? {
    imageURL.flatMap { TodayFormat.host($0.absoluteString) }
  }

  /// The story's permalink with share tags; nil when the page has no story id.
  public func shareURL(lang: Lang) -> URL? {
    guard let id = row.itemId, !id.isEmpty else { return nil }
    let id8 = String(id.prefix(8))
    let query =
      "lang=\(lang.rawValue)&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=brief-\(id8)"
    return URL(string: "\(StoryShare.origin)/\(id8)?\(query)")
  }
}
