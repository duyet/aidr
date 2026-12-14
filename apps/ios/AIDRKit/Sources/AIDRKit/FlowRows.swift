import CoreGraphics

public enum FlowRows {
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

  /// The width the rows take: the widest row, with each item cut to `maxWidth`. It never passes a finite `maxWidth`, even when one item alone is wider.
  public static func usedWidth(for widths: [CGFloat], maxWidth: CGFloat, spacing: CGFloat) -> CGFloat {
    let fitted = widths.map { min($0, maxWidth) }
    return rows(for: fitted, maxWidth: maxWidth, spacing: spacing)
      .map { row in fitted[row].reduce(0, +) + spacing * CGFloat(row.count - 1) }
      .max() ?? 0
  }
}
