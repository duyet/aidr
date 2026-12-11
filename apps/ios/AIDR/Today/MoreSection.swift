import AIDRKit
import SwiftUI

/// Under the brief: the stories about the reader's interests (For you), every
/// other story of the day in rank order, then the earlier days the reader asks
/// for, one at a time. The brief above is the same for every reader.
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
      feed, lang: lang, category: filter.category, tag: filter.tag, limit: store.digestLimit ?? prefs.digestCount)
    let inBrief = Set(brief.compactMap(\.itemId))
    let others = TodayMore.rest(filter.ranked, excluding: inBrief)
    // A topic or tag the reader picked in the sheet is the filter then; For you steps aside.
    // With "Only my topics" every row is theirs already, so For you steps aside too.
    let only = prefs.topicFilter
    let picks =
      filter.category == nil && filter.tag == nil && only.isEmpty
      ? Personalize.picks(others, interests: prefs.interests) : []
    let picked = Set(picks.map(\.id))
    let rest = others.filter { !picked.contains($0.id) }
    let earlier = TodayMore.earlier(
      store.earlierDays, excluding: inBrief.union(filter.stories.map(\.id)), lang: lang, bilingual: prefs.bilingual,
      category: filter.category, tag: filter.tag, only: only)
    // A swipe on the story screen moves along everything listed here.
    let ids = picks.map(\.id) + rest.map(\.id) + earlier.flatMap { $0.stories.map(\.id) }
    LazyVStack(alignment: .leading, spacing: 0) {
      if !picks.isEmpty {
        forYouHeader(prefs.interests)
        ForEach(Array(picks.enumerated()), id: \.element.id) { index, story in
          row(story, id: "for-you-row-\(index + 1)", neighbors: ids)
        }
      }
      if !only.isEmpty, rest.isEmpty {
        NoTopicMatch(
          lang: lang,
          text: lang == .vi
            ? "Hôm nay không còn tin nào khác về chủ đề của bạn." : "No other stories on your topics today.",
          idPrefix: "more"
        )
        .padding(.horizontal, Spacing.lg)
        .padding(.top, Spacing.xl)
      }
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

  /// Why an earlier day lists nothing: the topic, else no story has a title in this language.
  private var emptyDay: String {
    if !prefsStore.prefs.topicFilter.isEmpty {
      return lang == .vi ? "Không có tin nào về chủ đề của bạn." : "No stories on your topics."
    }
    if filter.category == nil, filter.tag == nil {
      return lang == .vi ? "Không có tin nào cho ngày này." : "No stories for this day."
    }
    return lang == .vi ? "Không có tin nào trong chủ đề này." : "No stories in this topic."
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

  /// "For you", the interests it follows, and why it is there.
  private func forYouHeader(_ interests: Set<ReaderInterest>) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(lang == .vi ? "Dành cho bạn" : "For you")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("for-you-header")
      Text(
        lang == .vi
          ? "Theo chủ đề bạn theo dõi: \(ReaderInterest.list(interests, lang: lang)). Lọc ngay trên iPhone này; bản tin phía trên vẫn giống với mọi người."
          : "From your interests: \(ReaderInterest.list(interests, lang: lang)). Picked on this iPhone; the brief above is the same for everyone."
      )
      .font(.inter(12.5, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, Spacing.lg)
    .padding(.top, Spacing.xl)
    .padding(.bottom, Spacing.xs)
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
