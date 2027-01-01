import CoreGraphics
import Foundation

public enum BriefPictureKind: Equatable, Sendable {
  case photo
  case card

  public static let photoAspects: ClosedRange<CGFloat> = 0.6...1.6
  public static let photoMinPixelWidth = 900
  public static let cardAspects: ClosedRange<CGFloat> = (4.0 / 5.0)...1.91

  public static func of(aspect: CGFloat, pixelWidth: Int) -> BriefPictureKind {
    photoAspects.contains(aspect) && pixelWidth >= photoMinPixelWidth ? .photo : .card
  }

  public static func cardAspect(for aspect: CGFloat) -> CGFloat {
    guard aspect.isFinite, aspect > 0 else { return cardAspects.upperBound * 0.93 }
    return min(max(aspect, cardAspects.lowerBound), cardAspects.upperBound)
  }
}

extension BriefStory {
  public func meta(lang: Lang, now: Date) -> String {
    metaParts(lang: lang, now: now).text
  }

  public func metaParts(lang: Lang, now: Date) -> RowMeta {
    let category = row.category.flatMap { category -> String? in
      guard !category.isEmpty, lang == .en || Topic.isKnownCategory(category) else { return nil }
      return category
    }
    return RowMeta(
      topic: category.map { Topic.label($0, lang: lang) },
      topicColor: category.map { Topic.color(forCategory: $0) },
      source: SourceMarks.mark(host: host),
      age: publishedAt.map { TodayFormat.ago($0, now: now, lang: lang, short: true) },
      viewText: ViewCountFormat.short(row.views ?? 0, lang: lang),
      viewLabel: ViewCountFormat.full(row.views ?? 0, lang: lang))
  }

  public var imageHost: String? {
    let urls = (sources + moreSources).compactMap(\.url)
    if let label = StoryDetail.imageCredit(picture: imageURL, article: nil, sources: urls) {
      return label
    }
    if let imageURL, let picture = TodayFormat.host(imageURL.absoluteString), StoryDetail.isImageCDN(picture) {
      return host
    }
    return imageURL.flatMap { TodayFormat.host($0.absoluteString) }
  }

  public func shareURL(lang: Lang) -> URL? {
    guard let id = row.itemId, !id.isEmpty else { return nil }
    let id8 = String(id.prefix(8))
    let query =
      "lang=\(lang.rawValue)&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=brief-\(id8)"
    return URL(string: "\(StoryShare.origin)/\(id8)?\(query)")
  }
}
