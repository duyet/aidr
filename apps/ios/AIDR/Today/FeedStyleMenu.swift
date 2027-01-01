import AIDRKit
import SwiftUI

enum FeedGrid {
  static func items(width: CGFloat, columns: Int) -> [GridItem] {
    let inner = max(0, width - Spacing.lg * 2)
    let minimum = FeedLayout.columnMinimum(gridWidth: inner, columns: columns, spacing: Spacing.md)
    return [GridItem(.adaptive(minimum: max(1, minimum - 1)), spacing: Spacing.md)]
  }
}

struct FeedStyleMenu: View {
  let lang: Lang
  /// A toolbar needs the full tap size from the label. Elsewhere the button style brings its own.
  var inBar = true

  @AppStorage(SettingsKey.feedStyle) private var raw = FeedStyle.automatic.rawValue

  private var style: FeedStyle { FeedStyle(rawValue: raw) ?? .automatic }

  var body: some View {
    Menu {
      ForEach(FeedStyle.allCases, id: \.self) { choice in
        Button {
          raw = choice.rawValue
        } label: {
          if choice == style {
            Label(title(choice), systemImage: "checkmark")
          } else {
            Text(title(choice))
          }
        }
        .accessibilityIdentifier("today-feed-style-\(choice.rawValue)")
      }
    } label: {
      Image(systemName: style == .list ? "list.bullet" : "square.grid.2x2")
        .font(.system(size: inBar ? 16 : 14, weight: .semibold))
        .frame(minWidth: inBar ? 44 : nil, minHeight: inBar ? 44 : nil)
        .contentShape(Rectangle())
    }
    .accessibilityLabel(lang.pick("Bố cục tin", "Story layout"))
    .accessibilityValue(title(style))
    .accessibilityIdentifier("today-feed-style")
  }

  private func title(_ style: FeedStyle) -> String {
    switch style {
    case .automatic: lang.pick("Tự động", "Automatic")
    case .list: lang.pick("Danh sách", "List")
    case .grid: lang.pick("Lưới", "Grid")
    }
  }
}
