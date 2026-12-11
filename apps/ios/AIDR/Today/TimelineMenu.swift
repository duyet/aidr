import AIDRKit
import SwiftUI

extension TodayTimeline {
  /// The row in the logo menu.
  func title(_ lang: Lang) -> String {
    switch self {
    case .news: lang.pick("Tin tức", "News")
    case .papers: DailyPick.paper.title(lang)
    case .models: DailyPick.models.title(lang)
    }
  }

  /// The name beside the logo in Today's bar.
  func masthead(_ lang: Lang) -> String {
    switch self {
    case .news: "AI;DR"
    case .papers: lang.pick("Paper", "Papers")
    case .models: lang.pick("Model", "Models")
    }
  }

  var symbol: String {
    switch self {
    case .news: "newspaper"
    case .papers: DailyPick.paper.symbol
    case .models: DailyPick.models.symbol
    }
  }
}

/// The logo and name in Today's bar, and a quiet menu behind them: the day's
/// news, the paper of the day with the earlier picks, or the model releases,
/// each a timeline of its own. The choice is saved in ReaderPrefs.
struct TimelineMenu: View {
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    let current = prefsStore.prefs.timeline
    Menu {
      ForEach(TodayTimeline.allCases, id: \.self) { mode in
        Button {
          prefsStore.prefs.timeline = mode
        } label: {
          // The chosen one carries the checkmark in place of its symbol.
          Label(mode.title(lang), systemImage: mode == current ? "checkmark" : mode.symbol)
        }
        .accessibilityAddTraits(mode == current ? .isSelected : [])
        .accessibilityIdentifier("timeline-\(mode.rawValue)")
      }
    } label: {
      HStack(spacing: Spacing.sm) {
        LogoMark()
        Text(current.masthead(lang))
          .font(.headline(19, .semibold, relativeTo: .title3))
          .tracking(-0.3)
          .foregroundStyle(Palette.foreground)
        Image(systemName: "chevron.down")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityHidden(true)
      }
      .fixedSize()
      .contentShape(Rectangle())
    }
    // Bar items keep the bar's size, as system ones do: at the largest text
    // sizes a wider masthead pushes Settings into the bar's overflow menu.
    // A long press shows it large instead.
    .dynamicTypeSize(...DynamicTypeSize.large)
    .accessibilityShowsLargeContentViewer()
    .accessibilityLabel("AI;DR, \(current.title(lang))")
    .accessibilityHint(lang.pick(
      "Chuyển giữa tin tức, paper trong ngày và model mới ra mắt.",
      "Switches between the news, the paper of the day and model releases."))
    .accessibilityIdentifier("timeline-menu")
    .sensoryFeedback(.selection, trigger: current)
  }
}
