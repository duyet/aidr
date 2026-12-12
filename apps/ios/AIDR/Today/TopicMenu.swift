import AIDRKit
import SwiftUI

/// What Today shows once the reader's choice is applied: the day's stories,
/// how many each topic covers, the trending tags they offer, and the choice
/// itself. The topics are the reader's interests (`ReaderPrefs.interests`, also
/// set in onboarding and Settings > Interests), saved across launches. They
/// order the page (For you) and narrow it only with "Only my topics" on. A tag
/// that left the feed on refresh no longer applies.
struct TodayFilter {
  let date: String?
  let stories: [TodayStory]
  let counts: [ReaderInterest: Int]
  let tags: [TodayChip]
  let interests: Set<ReaderInterest>
  /// The topics the lists keep: the interests with "Only my topics" on, else none.
  let only: Set<ReaderInterest>
  let tag: String?
  /// `stories` with the tag and, with "Only my topics", on the topics, without the ones the reader hid.
  let ranked: [TodayStory]
  /// With "Only my topics" on, how many of today's stories are on the topics.
  let onTopics: Int?

  /// "Only my topics" or a tag narrows the lists. The brief stays whole for topics.
  var isFiltered: Bool { !only.isEmpty || tag != nil }

  /// "Only my topics" is on and none of today's stories is on the topics,
  /// whatever the tag: turning the switch off brings stories back.
  var noTopicMatch: Bool { onTopics == 0 && !stories.isEmpty }

  @MainActor init(store: TodayStore, feed: Feed, lang: Lang, prefs: ReaderPrefs) {
    let today = TodayStories.today(feed, lang: lang, bilingual: prefs.bilingual)
    let tags = TodayStories.tagChips(feed.trending, stories: today.stories)
    let tag = tags.contains { $0.name == store.tag } ? store.tag : nil
    // A story the reader hid leaves every list under the brief. The brief keeps it.
    let hidden = LearnedTaste.shared.hidden
    date = today.date
    stories = today.stories
    counts = TodayStories.interestCounts(today.stories)
    self.tags = tags
    interests = prefs.interests
    only = prefs.topicFilter
    self.tag = tag
    ranked = TodayStories.filter(today.stories, interests: prefs.topicFilter, tag: tag).filter { !hidden.contains($0.id) }
    onTopics = prefs.topicFilter.isEmpty ? nil : TodayStories.filter(today.stories, interests: prefs.topicFilter).count
  }
}

/// The topic control in Today's bar. Its label names the topics; it opens
/// `TopicSheet`, where the reader picks what to show.
struct TopicMenu: View {
  let store: TodayStore
  let lang: Lang
  @Binding var isPresented: Bool

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    if let feed = store.feed {
      let filter = TodayFilter(store: store, feed: feed, lang: lang, prefs: prefsStore.prefs)
      let heading = heading(filter)
      Button {
        isPresented = true
      } label: {
        HStack(spacing: 4) {
          Text(heading)
            .font(.inter(15, .medium, relativeTo: .subheadline))
            .lineLimit(1)
          Image(systemName: "chevron.down")
            .font(.system(size: 11, weight: .semibold))
            .accessibilityHidden(true)
        }
        .foregroundStyle(Palette.foreground)
      }
      .accessibilityIdentifier("topic-menu")
      .sensoryFeedback(.selection, trigger: heading)
      .sensoryFeedback(.selection, trigger: store.mode)
    }
  }

  /// "All topics", the one topic or how many topics "Only my topics" keeps, or the chosen tag.
  /// Vietnamese says "Chủ đề" here, not "Tất cả chủ đề": the logo's menu chevron
  /// made the masthead wider, and the longer label pushed Settings into the bar's
  /// overflow menu at the largest text size. The sheet's chip keeps the long name.
  private func heading(_ filter: TodayFilter) -> String {
    if !filter.only.isEmpty { return InterestsSettingsScreen.summary(filter.only, lang: lang) }
    if let tag = filter.tag { return "#" + tag }
    return lang == .vi ? "Chủ đề" : "All topics"
  }
}

/// What to show (the brief or every story), how many brief rows, which topics
/// the reader follows, "Only my topics", and which trending tag. Each choice
/// applies at once. Topics are a multiple choice, so a topic, All topics and
/// the switch keep the sheet open until Done; the other choices close it.
struct TopicSheet: View {
  let store: TodayStore
  let feed: Feed
  let lang: Lang
  /// Pushes a daily pick on Today's stack once the sheet closes.
  let open: (Route) -> Void

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.dismiss) private var dismiss

  private var count: Int { store.digestLimit ?? prefsStore.prefs.digestCount }

  var body: some View {
    let filter = TodayFilter(store: store, feed: feed, lang: lang, prefs: prefsStore.prefs)
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.lg) {
        section(lang == .vi ? "Hiển thị" : "Show") { modeControl }
        if store.mode == .brief {
          section(lang == .vi ? "Số tin" : "Count") { countControl }
        }
        section(lang == .vi ? "Mục mỗi ngày" : "Daily picks") { dailyPicks }
        section(lang == .vi ? "Chủ đề" : "Topics") {
          topics(filter)
          onlyMine
        }
        if !filter.tags.isEmpty {
          section(lang == .vi ? "Thẻ" : "Tags") { tags(filter) }
        }
      }
      // Done sits on the first heading's line, so the sections stay where they were.
      .overlay(alignment: .topTrailing) {
        Button(lang == .vi ? "Xong" : "Done") { dismiss() }
          .font(.inter(16, .semibold, relativeTo: .body))
          .foregroundStyle(Palette.accent)
          .frame(minWidth: 44, minHeight: 44)
          .offset(y: -14)
          .accessibilityIdentifier("topic-sheet-done")
      }
      .padding(.horizontal, Spacing.lg)
      .padding(.top, Spacing.xl)
      .padding(.bottom, Spacing.lg)
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("topic-sheet")
  }

  private var modeControl: some View {
    segments {
      segment(lang == .vi ? "Bản tin" : "The brief", on: store.mode == .brief, id: "today-mode-brief") {
        store.mode = .brief
      }
      segment(lang == .vi ? "Tất cả tin" : "All stories", on: store.mode == .ranked, id: "today-mode-ranked") {
        store.mode = .ranked
      }
    }
  }

  private var countControl: some View {
    segments {
      ForEach(ReaderPrefs.digestCounts, id: \.self) { value in
        segment(String(value), on: value == count, id: "digest-count-\(value)") {
          guard value != count else { return }
          store.digestLimit = value
          if value != prefsStore.prefs.digestCount { prefsStore.prefs.digestCount = value }
        }
      }
    }
  }

  /// The reader's interests: pick any number. They move up under the brief
  /// (For you). All topics shows every story again: it turns "Only my topics"
  /// off and clears the tag, and keeps the topics.
  private func topics(_ filter: TodayFilter) -> some View {
    FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
      chip(lang == .vi ? "Tất cả chủ đề" : "All topics", on: !filter.isFiltered, id: "chip-all", closes: false) {
        prefsStore.prefs.onlyMyTopics = false
        store.tag = nil
      }
      ForEach(ReaderInterest.allCases) { interest in
        let isOn = filter.interests.contains(interest)
        chip(
          interest.title(lang), count: filter.counts[interest] ?? 0, dot: interest.color, on: isOn,
          id: "chip-\(interest.rawValue)", closes: false
        ) {
          prefsStore.prefs.interests.formSymmetricDifference([interest])
        }
      }
    }
  }

  /// "Only my topics", the same switch as in Settings > Interests: the lists
  /// under the brief and All stories keep just the reader's topics. Off by default.
  private var onlyMine: some View {
    let prefs = Binding(
      get: { prefsStore.prefs.onlyMyTopics },
      set: { value in withAnimation(Motion.spring) { prefsStore.prefs.onlyMyTopics = value } })
    return VStack(alignment: .leading, spacing: 2) {
      Toggle(lang == .vi ? "Chỉ chủ đề của tôi" : "Only my topics", isOn: prefs)
        .font(.inter(15, .medium, relativeTo: .body))
        .foregroundStyle(Palette.foreground)
        .tint(Palette.signal)
        .frame(minHeight: 44)
        .accessibilityIdentifier("topic-sheet-only-mine")
      Text(
        lang == .vi
          ? "Chỉ hiện tin về các chủ đề đã chọn. Bản tin vẫn giống với mọi người."
          : "Lists only stories on the topics you picked. The brief stays the same for everyone."
      )
      .font(.inter(12.5, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  /// The paper of the day and the model releases: pages of their own, not filters.
  private var dailyPicks: some View {
    FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
      ForEach(DailyPick.allCases) { pick in
        Button {
          dismiss()
          open(pick.route)
        } label: {
          Label(pick.title(lang), systemImage: pick.symbol)
            .font(.inter(14, .medium, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
            .lineLimit(1)
            .padding(.horizontal, 12)
            .frame(minHeight: 36)
            .background(Palette.muted, in: Capsule())
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("daily-pick-\(pick.rawValue)")
      }
    }
  }

  private func tags(_ filter: TodayFilter) -> some View {
    FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
      ForEach(filter.tags) { tag in
        let isOn = filter.tag == tag.name
        chip("#\(tag.name)", count: tag.count, small: true, on: isOn, id: "tag-\(tag.name)") {
          store.tag = isOn ? nil : tag.name
        }
      }
    }
  }

  private func choose(_ change: () -> Void) {
    withAnimation(Motion.spring) { change() }
    dismiss()
  }

  private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(title)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .accessibilityAddTraits(.isHeader)
      content()
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func segments<Content: View>(@ViewBuilder content: () -> Content) -> some View {
    HStack(spacing: Spacing.xs) {
      content()
    }
    .padding(Spacing.xs)
    .background(Palette.muted, in: Capsule())
  }

  private func segment(_ title: String, on: Bool, id: String, change: @escaping () -> Void) -> some View {
    Button {
      choose(change)
    } label: {
      Text(title)
        .font(.inter(14, .medium, relativeTo: .subheadline))
        .multilineTextAlignment(.center)
        .foregroundStyle(on ? Palette.primaryForeground : Palette.foreground)
        .frame(maxWidth: .infinity, minHeight: 44)
        .background(on ? Palette.primary : Color.clear, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier(id)
  }

  /// A topic or tag capsule with its story count. The capsule is small; the
  /// tap target around it is 44 pt. `closes` false keeps the sheet open.
  private func chip(
    _ title: String, count: Int? = nil, dot: TopicColor? = nil, small: Bool = false, on: Bool, id: String,
    closes: Bool = true, change: @escaping () -> Void
  ) -> some View {
    Button {
      if closes {
        choose(change)
      } else {
        withAnimation(Motion.spring) { change() }
      }
    } label: {
      HStack(spacing: 6) {
        if let dot {
          Circle().fill(Palette.topic(dot)).frame(width: 6, height: 6)
        }
        Text(title)
          .font(.inter(small ? 13 : 14, .medium, relativeTo: small ? .footnote : .subheadline))
          .foregroundStyle(on ? Palette.primaryForeground : Palette.foreground)
        if let count {
          Text(String(count))
            .font(.inter(12, relativeTo: .caption))
            .foregroundStyle(on ? Palette.primaryForeground : Palette.mutedForeground)
        }
      }
      .lineLimit(1)
      .padding(.horizontal, small ? 10 : 12)
      .frame(minHeight: small ? 30 : 36)
      .background(on ? Palette.primary : Palette.muted, in: Capsule())
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier(id)
  }
}
