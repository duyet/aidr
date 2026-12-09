import CoreGraphics

/// Row breaking for wrapping layouts (tag chips). The SwiftUI layout measures
/// and places with this one function, so the height it reports is the height
/// it fills.
public enum FlowRows {
  /// Splits items of the given widths into rows, left to right. An item starts
  /// a new row when it would pass `maxWidth`; the first item of a row always
  /// stays, however wide. Returns the index range of each row.
  public static func rows(for widths: [CGFloat], maxWidth: CGFloat, spacing: CGFloat) -> [Range<Int>] {
    var rows: [Range<Int>] = []
    var start = 0
    var lineWidth: CGFloat = 0
    for (index, width) in widths.enumerated() {
      if index > start, lineWidth + spacing + width > maxWidth {
        rows.append(start..<index)
        start = index
        lineWidth = width
      } else {
        lineWidth = index == start ? width : lineWidth + spacing + width
      }
    }
    if start < widths.count { rows.append(start..<widths.count) }
    return rows
  }
}
