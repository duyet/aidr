import AIDRKit
import SwiftUI

extension TodayTimeline {
  func title(_ lang: Lang) -> String {
    switch self {
    case .news: lang.pick("Tin tức", "News")
    case .papers: DailyPick.paper.title(lang)
    case .models: DailyPick.models.title(lang)
    }
  }

  func masthead(_ lang: Lang) -> String {
    switch self {
    case .news: "AI;DR"
    case .papers: lang.pick("Paper", "Papers")
    case .models: "Models"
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

struct TimelineMenu: View {
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    let current = prefsStore.prefs.timeline
    Menu {
      ForEach(TodayTimeline.allCases, id: \.self) { mode in
        Button {
          if mode != current { track(.timelineSwitch(to: .init(rawValue: mode.rawValue) ?? .news)) }
          prefsStore.prefs.timeline = mode
        } label: {
          Label(mode.title(lang), systemImage: mode == current ? "checkmark" : mode.symbol)
        }
        .accessibilityAddTraits(mode == current ? .isSelected : [])
        .accessibilityIdentifier("timeline-\(mode.rawValue)")
      }
    } label: {
      HStack(spacing: Spacing.sm) {
        BrandMark()
        Text(current.masthead(lang))
          .font(TopicMenu.barFont(19, .semibold, design: ReaderStyle.current.headFont.design))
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
    .accessibilityShowsLargeContentViewer {
      Image(systemName: current.symbol)
      Text(current.masthead(lang))
    }
    .accessibilityLabel("AI;DR, \(current.title(lang))")
    .accessibilityHint(lang.pick(
      "Chuyển giữa tin tức, Paper of the day và model mới ra mắt.",
      "Switches between the news, the paper of the day and model releases."))
    .accessibilityIdentifier("timeline-menu")
    .sensoryFeedback(.selection, trigger: current)
  }
}
