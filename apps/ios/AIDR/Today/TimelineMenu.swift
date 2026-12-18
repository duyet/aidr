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
      timelineChoices(lang: lang, current: current, select: select)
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
      "Chạm hoặc nhấn giữ để chuyển tin tức, Paper of the day và model mới ra mắt.",
      "Tap or press and hold to switch the news, the paper of the day and model releases."))
    .accessibilityIdentifier("timeline-menu")
    .contextMenu { timelineChoices(lang: lang, current: current, idPrefix: "timeline-hold", select: select) }
    .sensoryFeedback(.selection, trigger: current)
  }

  private func select(_ mode: TodayTimeline) {
    let current = prefsStore.prefs.timeline
    if mode != current { track(.timelineSwitch(to: .init(rawValue: mode.rawValue) ?? .news)) }
    prefsStore.prefs.timeline = mode
  }
}

/// The three timelines. Used by the masthead menu, its long-press menu, and the Today tab's long-press menu.
@MainActor
@ViewBuilder func timelineChoices(
  lang: Lang, current: TodayTimeline, idPrefix: String = "timeline",
  select: @escaping @MainActor (TodayTimeline) -> Void
) -> some View {
  ForEach(TodayTimeline.allCases, id: \.self) { mode in
    Button {
      select(mode)
    } label: {
      Label(mode.title(lang), systemImage: mode == current ? "checkmark" : mode.symbol)
    }
    .accessibilityAddTraits(mode == current ? .isSelected : [])
    .accessibilityIdentifier("\(idPrefix)-\(mode.rawValue)")
  }
}

/// The Today tab. A long press opens the same switch as the masthead.
struct TodayTabLabel: View {
  let lang: Lang
  @Environment(ReaderPrefsStore.self) private var prefs

  var body: some View {
    Label(lang.pick("Hôm nay", "Today"), systemImage: "newspaper")
      .contextMenu {
        timelineChoices(lang: lang, current: prefs.prefs.timeline, idPrefix: "timeline-tab") { mode in
          if mode != prefs.prefs.timeline {
            track(.timelineSwitch(to: .init(rawValue: mode.rawValue) ?? .news))
          }
          prefs.prefs.timeline = mode
        }
      }
  }
}
