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
  /// "Regulation · The Verge · 22h": the line over a story page. The
  /// category reads in the reader's language; a part the story lacks is left out.
  public func meta(lang: Lang, now: Date) -> String {
    metaParts(lang: lang, now: now).text
  }

  /// The parts of the line over a story page, for the view that draws the source's mark.
  public func metaParts(lang: Lang, now: Date) -> RowMeta {
    let category = row.category.flatMap { category -> String? in
      guard !category.isEmpty, lang == .en || Topic.isKnownCategory(category) else { return nil }
      return category
    }
    return RowMeta(
      topic: category.map { Topic.label($0, lang: lang) },
      topicColor: category.map { Topic.color(forCategory: $0) },
      source: SourceMarks.mark(host: host),
      age: publishedAt.map { TodayFormat.ago($0, now: now, lang: lang, short: true) })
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
