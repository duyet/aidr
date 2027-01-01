import Foundation

/// The combined open count for one story. Missing and zero stay blank.
/// The full phrase is the accessible label. The short phrase is what a tight row draws.
public enum ViewCountFormat {
  public static func full(_ count: Int, lang: Lang) -> String? {
    guard count > 0 else { return nil }
    let digits = grouped(count, separator: lang == .vi ? "." : ",")
    if lang == .vi { return "\(digits) lượt xem" }
    return count == 1 ? "1 view" : "\(digits) views"
  }

  /// From 10,000 the row shows thousands with one decimal: `12.3K`, `12,3 N`.
  /// An exact thousand drops the decimal. The unit stays K or N past a million,
  /// because the contract names those two and no larger one.
  public static func short(_ count: Int, lang: Lang) -> String? {
    guard count > 0 else { return nil }
    guard count >= 10_000 else { return full(count, lang: lang) }
    let tenths = Int((Double(count) / 100).rounded())
    let whole = tenths / 10
    let fraction = abs(tenths % 10)
    let digits = grouped(whole, separator: lang == .vi ? "." : ",")
    if lang == .vi {
      return fraction == 0 ? "\(digits) N" : "\(digits),\(fraction) N"
    }
    return fraction == 0 ? "\(digits)K" : "\(digits).\(fraction)K"
  }

  private static func grouped(_ value: Int, separator: Character) -> String {
    let digits = String(abs(value))
    var out = ""
    for (index, character) in digits.enumerated() {
      if index > 0, (digits.count - index).isMultiple(of: 3) { out.append(separator) }
      out.append(character)
    }
    return out
  }
}
