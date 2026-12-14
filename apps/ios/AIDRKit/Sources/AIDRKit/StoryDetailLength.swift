import Foundation

public struct SummaryVersions: Sendable, Equatable {
  public var veryShort: String?
  public var short: String?
  public var medium: String?

  public init(veryShort: String? = nil, short: String? = nil, medium: String? = nil) {
    self.veryShort = veryShort
    self.short = short
    self.medium = medium
  }

  init(_ item: Item, lang: Lang) {
    switch lang {
    case .vi: self.init(veryShort: item.summaryVeryShortVi, short: item.summaryVi, medium: item.summaryMediumVi)
    case .en: self.init(veryShort: item.summaryVeryShort, short: item.summary, medium: item.summaryMedium)
    }
  }

  func text(_ length: ReaderSummaryLength) -> String? {
    switch length {
    case .veryShort: veryShort
    case .short: short
    case .medium: medium
    }
  }
}

extension StoryDetail {
  /// The wanted version, else the short one in the same language; nil when both are blank.
  public static func pickSummary(
    _ versions: SummaryVersions, wanted: ReaderSummaryLength
  ) -> (text: String, length: ReaderSummaryLength)? {
    func present(_ text: String?) -> String? {
      let trimmed = text?.trimmingCharacters(in: .whitespacesAndNewlines)
      return trimmed?.isEmpty == false ? trimmed : nil
    }
    if let asked = present(versions.text(wanted)) { return (asked, wanted) }
    if let fallback = present(versions.short) { return (fallback, .short) }
    return nil
  }

  public static func summary(_ item: Item, lang: Lang, length: ReaderSummaryLength) -> [String] {
    guard let picked = pickSummary(SummaryVersions(item, lang: lang), wanted: length) else { return [] }
    return paragraphs(picked.text)
  }

  public static func summaryText(_ item: Item, lang: Lang, length: ReaderSummaryLength) -> String {
    summary(item, lang: lang, length: length).joined(separator: " ")
  }
}
