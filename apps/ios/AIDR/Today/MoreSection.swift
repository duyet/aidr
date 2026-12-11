import AIDRKit
import SwiftUI

/// Under the brief: every other story of the day in rank order, then the
/// earlier days the reader asks for, one at a time, on the reader's topics and
/// tag like the brief above.
struct MoreSection: View {
  let store: TodayStore
  let feed: Feed
  let lang: Lang
  let filter: TodayFilter
  var marks: [String: RankMark] = [:]
  var trending: Set<String> = []

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    let prefs = prefsStore.prefs
    let brief = TodayDigest.shown(
      feed, lang: lang, interests: filter.interests, tag: filter.tag, limit: store.digestLimit ?? prefs.digestCount)
    let inBrief = Set(brief.compactMap(\.itemId))
    let rest = TodayMore.rest(filter.ranked, excluding: inBrief)
    let earlier = TodayMore.earlier(
      store.earlierDays, excluding: inBrief.union(filter.stories.map(\.id)), lang: lang, bilingual: prefs.bilingual,
      interests: filter.interests, tag: filter.tag)
    // A swipe on the story screen moves along everything listed here.
    let ids = rest.map(\.id) + earlier.flatMap { $0.stories.map(\.id) }
    LazyVStack(alignment: .leading, spacing: 0) {
      if !rest.isEmpty {
        header(lang == .vi ? "Thêm hôm nay" : "More today", id: "more-header")
        ForEach(Array(rest.enumerated()), id: \.element.id) { index, story in
          row(story, id: "more-row-\(index + 1)", neighbors: ids)
        }
      }
      ForEach(earlier) { day in
        header(TodayFormat.dayTitle(day.date, lang: lang) ?? day.date, id: "earlier-day-\(day.date)")
        if day.stories.isEmpty {
          note(emptyDay)
        }
        ForEach(Array(day.stories.enumerated()), id: \.element.id) { index, story in
          row(story, id: "earlier-\(day.date)-row-\(index + 1)", neighbors: ids)
        }
      }
      // Also with nothing today in the reader's language: that is when yesterday matters most.
      if !feed.days.isEmpty, store.earlierPhase != .end { loadButton }
    }
  }

  /// Why an earlier day lists nothing: the topics, else no story has a title in this language.
  private var emptyDay: String {
    if !filter.isFiltered {
      return lang == .vi ? "Không có tin nào cho ngày này." : "No stories for this day."
    }
    return lang == .vi ? "Không có tin nào về chủ đề bạn chọn." : "No stories on your topics."
  }

  private func header(_ title: String, id: String) -> some View {
    Text(title)
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.foreground)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Spacing.lg)
      .padding(.top, Spacing.xl)
      .padding(.bottom, Spacing.xs)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier(id)
  }

  private func row(_ story: TodayStory, id: String, neighbors: [String]) -> some View {
    StoryRow(
      story: story, learned: feed.learnedKeywords, lang: lang, identifier: id, neighbors: neighbors,
      mark: marks[story.id], trending: trending.contains(story.id))
  }

  private func note(_ text: String) -> some View {
    Text(text)
      .font(.inter(14, relativeTo: .body))
      .foregroundStyle(Palette.mutedForeground)
      .padding(.horizontal, Spacing.lg)
      .padding(.vertical, Spacing.sm)
  }

  private var loadButton: some View {
    let loading = store.earlierPhase == .loading
    return VStack(alignment: .leading, spacing: 0) {
      if store.earlierPhase == .failed {
        note(lang == .vi ? "Không tải được ngày trước đó." : "Couldn't load the earlier day.")
          .accessibilityIdentifier("earlier-failed")
      }
      Button {
        Task { await store.loadEarlierDay() }
      } label: {
        Label(
          loading
            ? (lang == .vi ? "Đang tải…" : "Loading…") : (lang == .vi ? "Xem ngày trước đó" : "Load earlier day"),
          systemImage: "chevron.down"
        )
        .labelStyle(TrailingIconLabelStyle())
        .font(.inter(13.5, .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.accent)
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .disabled(loading)
      .accessibilityIdentifier("earlier-more")
    }
    .padding(.top, Spacing.md)
  }
}
