import AIDRKit
import SwiftUI

/// "TIN XẾP HẠNG HÔM NAY": the day's stories in rank order.
struct RankedSection: View {
  let stories: [TodayStory]
  /// A chip filters the list.
  let filtered: Bool
  let learned: [String]
  let lang: Lang
  var marks: [String: RankMark] = [:]
  /// Stories the Telegram channel posted as trending in `lang`: their rows carry a badge.
  var trending: Set<String> = []

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(lang == .vi ? "TIN XẾP HẠNG HÔM NAY" : "RANKED TODAY")
        .font(.mono(11, weight: .semibold))
        .tracking(1.1)
        .foregroundStyle(Palette.mutedForeground)
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xs)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("ranked-header")
      if stories.isEmpty {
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

/// Matches for the search field, over every story of the loaded days.
struct SearchResultsView: View {
  let results: [TodayStory]
  let query: String
  let learned: [String]
  let lang: Lang
  let refresh: @MainActor () async -> Void

  var body: some View {
    if results.isEmpty {
      ContentUnavailableView.search(text: query)
    } else {
      let ids = results.map(\.id)
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          Text(lang == .vi ? "\(results.count) KẾT QUẢ" : "\(results.count) RESULTS")
            .font(.mono(11, weight: .semibold))
            .tracking(1.1)
            .foregroundStyle(Palette.mutedForeground)
            .padding(.horizontal, Spacing.lg)
            .padding(.bottom, Spacing.xs)
            .accessibilityIdentifier("search-count")
          ForEach(Array(results.enumerated()), id: \.element.id) { index, story in
            StoryRow(
              story: story, learned: learned, lang: lang, identifier: "search-result-\(index + 1)",
              neighbors: ids)
          }
        }
        .padding(.bottom, Spacing.xxl)
      }
      .scrollDismissesKeyboard(.interactively)
      .refreshable { await refresh() }
    }
  }
}
