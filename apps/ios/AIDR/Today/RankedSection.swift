import AIDRKit
import SwiftUI

struct RankedSection: View {
  let stories: [TodayStory]
  let filtered: Bool
  var noTopicMatch = false
  let learned: [String]
  let lang: Lang
  var marks: [String: RankMark] = [:]
  var trending: Set<String> = []
  var columns: Int? = nil
  var width: CGFloat = 0

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(lang == .vi ? "Tất cả tin" : "All stories")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xs)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("ranked-header")
      if stories.isEmpty, noTopicMatch {
        NoTopicStories(lang: lang)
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
        if let columns {
          LazyVGrid(columns: FeedGrid.items(width: width, columns: columns), spacing: Spacing.md) {
            ForEach(Array(stories.enumerated()), id: \.element.id) { index, story in
              StoryRow(
                story: story, learned: learned, lang: lang, identifier: "ranked-row-\(index + 1)",
                rank: index + 1, neighbors: ids, mark: marks[story.id], trending: trending.contains(story.id),
                card: true
              )
            }
          }
          .padding(.horizontal, Spacing.lg)
          .animation(Motion.spring, value: ids)
        } else {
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
}
