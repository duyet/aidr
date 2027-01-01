import CoreGraphics
import Foundation

/// Where Today draws the news. Stored on the device, not in the synced prefs.
public enum FeedStyle: String, CaseIterable, Sendable {
  case automatic
  case list
  case grid
}

public enum FeedLayout {
  /// Two cards need a picture and a short title. Narrower than this stays one column.
  public static let narrow: CGFloat = 500
  /// A landscape iPad pane. Three cards fit; two would leave a wide empty gap.
  public static let landscape: CGFloat = 780

  /// Automatic is a grid on a regular-width iPad and a list on a phone.
  /// List is always a list. Grid is still one column when `columns` says so.
  public static func showsGrid(style: FeedStyle, regularWidth: Bool, pad: Bool) -> Bool {
    switch style {
    case .list: false
    case .grid: true
    case .automatic: regularWidth && pad
    }
  }

  /// Phone is always one column, including a wide landscape phone.
  /// A narrow split is one. A landscape pane at least `landscape` points wide is three.
  /// Anything else wide enough is two. An accessibility size drops one, never below one.
  public static func columns(width: CGFloat, height: CGFloat, phone: Bool, accessibility: Bool) -> Int {
    let base: Int
    if phone || width < narrow {
      base = 1
    } else if width > height, width >= landscape {
      base = 3
    } else {
      base = 2
    }
    return max(1, base - (accessibility ? 1 : 0))
  }

  /// Archive cards are always two across. A wide iPad pane takes three, unless the text is very large.
  public static func archiveColumns(width: CGFloat, phone: Bool, accessibility: Bool) -> Int {
    !phone && !accessibility && width >= 900 ? 3 : 2
  }

  /// Card columns for a list page of the Feed tab, or nil for the list. A page is one screen tall and does
  /// not scroll, so cards need a regular iPad, room for two across and a text size below accessibility.
  public static func pageColumns(
    style: FeedStyle, regularWidth: Bool, pad: Bool, pane: CGSize, accessibility: Bool
  ) -> Int? {
    guard pad, regularWidth, !accessibility, showsGrid(style: style, regularWidth: regularWidth, pad: pad) else {
      return nil
    }
    let count = columns(width: pane.width, height: pane.height, phone: false, accessibility: false)
    return count > 1 ? count : nil
  }

  /// The cards that fit one page: the most rows whose pictures stay at least 0.36 as tall as the card is wide.
  /// `text` is the card's height without its picture. Nil when not even one row fits.
  public static func pageGrid(
    space: CGSize, columns: Int, stories: Int, text: CGFloat, spacing: CGFloat
  ) -> PageGrid? {
    guard columns > 0, stories > 0 else { return nil }
    let card = (space.width - spacing * CGFloat(columns - 1)) / CGFloat(columns)
    guard card > 0 else { return nil }
    let most = (stories + columns - 1) / columns
    for rows in stride(from: most, through: 1, by: -1) {
      let picture = (space.height - spacing * CGFloat(rows - 1)) / CGFloat(rows) - text
      if picture >= card * 0.36 {
        return PageGrid(count: min(stories, rows * columns), cardWidth: card, picture: min(picture, card * 9 / 16))
      }
    }
    return nil
  }

  public struct PageGrid: Equatable, Sendable {
    public let count: Int
    public let cardWidth: CGFloat
    public let picture: CGFloat
  }

  /// The adaptive minimum that fits `columns` across `gridWidth` and not one more,
  /// once the view subtracts a point for rounding.
  public static func columnMinimum(gridWidth: CGFloat, columns: Int, spacing: CGFloat) -> CGFloat {
    let count = max(columns, 1)
    guard gridWidth > 0 else { return 10_000 }
    let gaps = spacing * CGFloat(max(count - 1, 0))
    return max(1, (gridWidth - gaps) / CGFloat(count))
  }
}
