import AIDRKit
import SwiftUI

/// "All stories": the day's stories in rank order.
struct RankedSection: View {
  let stories: [TodayStory]
  /// A chip filters the list.
  let filtered: Bool
  let learned: [String]
  let lang: Lang
  var marks: [String: RankMark] = [:]
  /// Stories the Telegram channel posted as trending in `lang`: their rows carry a badge.
  var trending: Set<String> = []

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(lang == .vi ? "Tất cả tin" : "All stories")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xs)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("ranked-header")
      if stories.isEmpty, !prefsStore.prefs.topicFilter.isEmpty {
        NoTopicMatch(
          lang: lang,
          text: lang == .vi ? "Hôm nay không có tin nào về chủ đề của bạn." : "No stories on your topics today.",
          idPrefix: "ranked"
        )
        .padding(Spacing.lg)
      } else if stories.isEmpty {
        Text(
          !filtered
            ? (lang == .vi ? "Chưa có tin nào hôm nay." : "No stories yet today.")
            : (lang == .vi ? "Chưa có tin nào trong chủ đề này hôm nay." : "No stories in this topic today.")
        )
        .font(.inter(14, relativeTo: .body))
        .foregroundStyle(Palette.mutedForeground)
        .padding(Spacing.lg)
      } else {
        let ids = stories.map(\.id)
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(Array(stories.enumerated()), id: \.element.id) { index, story in
            StoryRow(
              story: story, learned: learned, lang: lang, identifier: "ranked-row-\(index + 1)",
              isLead: index == 0, rank: index + 1, neighbors: ids,
              mark: marks[story.id], trending: trending.contains(story.id)
            )
            .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .top)))
          }
        }
        .animation(Motion.spring, value: ids)
      }
    }
  }
}
