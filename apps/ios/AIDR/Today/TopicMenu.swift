import AIDRKit
import SwiftUI

/// What Today shows once the reader's choice is applied: the day's stories,
/// how many of the stories on the page (the day's and the brief's) each topic
/// covers, the trending tags worth offering, and the choice itself. The topics are the reader's interests (`ReaderPrefs.interests`, also
/// set in onboarding and Settings > Interests), saved across launches. They
/// order the page (For you) and narrow it only with "Only my topics" on. A tag
/// that left the feed on refresh no longer applies.
struct TodayFilter {
  let date: String?
  let stories: [TodayStory]
  /// How many stories the page puts in front of the reader, the brief's
  /// included (`TodayStories.scope`), less the ones the reader hid. Just
  /// after midnight the new day holds a few stories and the brief still cites
  /// yesterday's, so this is more than `stories`.
  let covered: Int
  /// Per topic, over those same stories.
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

  /// Tags the sheet offers at most, each on at least `tagFloor` of today's
  /// stories: a tag that keeps one story is a link, not a filter.
  static let tagLimit = 6
  static let tagFloor = 2

  @MainActor init(store: TodayStore, feed: Feed, lang: Lang, prefs: ReaderPrefs) {
    let today = TodayStories.today(feed, lang: lang, bilingual: prefs.bilingual)
    let scope = TodayStories.scope(feed, lang: lang, bilingual: prefs.bilingual)
    let tags = TodayStories.tagChips(feed.trending, stories: scope, limit: Self.tagLimit, atLeast: Self.tagFloor)
    let tag = tags.contains { $0.name == store.tag } ? store.tag : nil
    // A story the reader hid leaves every list under the brief. The brief keeps it.
    let hidden = LearnedTaste.shared.hidden
    date = today.date
    stories = today.stories
    let shown = scope.filter { !hidden.contains($0.id) }
    covered = shown.count
    counts = TodayStories.interestCounts(shown)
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
  /// overflow menu at the largest text size.
  private func heading(_ filter: TodayFilter) -> String {
    if !filter.only.isEmpty { return InterestsSettingsScreen.summary(filter.only, lang: lang) }
    if let tag = filter.tag { return "#" + tag }
    return lang == .vi ? "Chủ đề" : "All topics"
  }
}

/// Today's display sheet, in the order a reader decides: what to show (the
/// brief or every story, and how long the brief is), which topics they follow
/// and whether the lists keep only those, a trending tag, then the daily pages.
/// Each choice applies at once. Topics are a multiple choice, so a topic, the
/// switch and Clear filter keep the sheet open until Done; the single choices
/// (Show, the brief's length, a tag, a daily page) close it.
///
/// Every control says its state and does something: no length the brief cannot
/// fill, no tag with nothing to show, no switch that is on with nothing to keep
/// (owner's TestFlight note, build 473). Topics are the exception since build
/// 502: all seventeen are offered, so a reader can follow one the day does not cover.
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
    let lengths = BriefLength.choices(rows: TodayDigest.unique(TodayDigest.rows(feed, lang: lang)).count)
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.xl) {
        VStack(alignment: .leading, spacing: Spacing.md) {
          header
          modeControl
          if store.mode == .brief, !lengths.isEmpty {
            VStack(alignment: .leading, spacing: Spacing.sm) {
              heading(lang.pick("Số tin trong bản tin", "Stories in the brief"))
              countControl(lengths)
            }
            .padding(.top, Spacing.xs)
          }
        }
        VStack(alignment: .leading, spacing: Spacing.sm) {
          HStack(alignment: .firstTextBaseline, spacing: Spacing.md) {
            heading(lang.pick("Chủ đề", "Topics"))
            Spacer(minLength: 0)
            if filter.isFiltered { clearFilter }
          }
          caption(topicsCaption(filter))
          topics(filter)
          onlyMine(filter)
        }
        if !filter.tags.isEmpty {
          section(lang.pick("Thẻ nổi bật", "Trending tags")) { tags(filter) }
        }
        section(lang.pick("Mục mỗi ngày", "Daily picks")) { dailyPicks }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Spacing.lg)
      .padding(.top, Spacing.lg)
      .padding(.bottom, Spacing.xl)
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("topic-sheet")
  }

  /// The sheet's name and Done, on one line.
  private var header: some View {
    HStack(alignment: .center, spacing: Spacing.md) {
      Text(lang.pick("Hiển thị", "View"))
        .font(.inter(20, .semibold, relativeTo: .title3))
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 0)
      Button(lang.pick("Xong", "Done")) { dismiss() }
        .font(.inter(16, .semibold, relativeTo: .body))
        .foregroundStyle(Palette.accent)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityIdentifier("topic-sheet-done")
    }
  }

  private var modeControl: some View {
    segments {
      segment(lang.pick("Bản tin", "The brief"), on: store.mode == .brief, id: "today-mode-brief") {
        store.mode = .brief
      }
      segment(lang.pick("Tất cả tin", "All stories"), on: store.mode == .ranked, id: "today-mode-ranked") {
        store.mode = .ranked
      }
    }
  }

  /// How many rows the brief shows, out of the rows it has today. The last
  /// choice is the whole brief and says how many that is.
  private func countControl(_ lengths: [BriefLength]) -> some View {
    let chosen = BriefLength.chosen(count, in: lengths)
    return segments {
      ForEach(lengths) { length in
        segment(
          length.isAll ? lang.pick("Cả \(length.rows)", "All \(length.rows)") : String(length.rows),
          on: length == chosen, id: "digest-count-\(length.count)"
        ) {
          guard length != chosen else { return }
          store.digestLimit = length.count
          if length.count != prefsStore.prefs.digestCount { prefsStore.prefs.digestCount = length.count }
        }
      }
    }
  }

  /// What the counts on the chips count, what following a topic does, and
  /// why some topics are faded.
  private func topicsCaption(_ filter: TodayFilter) -> String {
    let n = filter.covered
    return lang.pick(
      "\(n) tin trong bản tin và hôm nay. Tin về chủ đề bạn chọn được đưa lên trước. Chủ đề mờ chưa có tin hôm nay.",
      "\(n) \(n == 1 ? "story" : "stories") in the brief and today. Stories on the topics you pick move up. Faded topics have none today.")
  }

  /// The reader's interests: pick any number. Every topic is offered, each
  /// with its icon: the ones with a story today first, with their counts, then
  /// the rest, faded but just as selectable, so a reader can follow a topic the
  /// day does not cover. A picked topic fills its capsule and moves its stories
  /// up under the brief (For you). Unfollowing the last one turns "Only my
  /// topics" off: it has nothing left to keep.
  private func topics(_ filter: TodayFilter) -> some View {
    FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
      ForEach(TodayStories.offeredInterests(filter.counts)) { interest in
        let isOn = filter.interests.contains(interest)
        chip(
          interest.title(lang), count: filter.counts[interest] ?? 0, symbol: interest.symbol, tint: interest.color,
          on: isOn, id: "chip-\(interest.rawValue)", closes: false
        ) {
          prefsStore.prefs.interests.formSymmetricDifference([interest])
          if prefsStore.prefs.interests.isEmpty { prefsStore.prefs.onlyMyTopics = false }
        }
      }
    }
  }

  /// Shows every story again: turns "Only my topics" off and clears the tag,
  /// and keeps the topics. Only there while something is filtered, so it never
  /// reads as a selected state next to the topics.
  private var clearFilter: some View {
    Button {
      withAnimation(Motion.spring) {
        prefsStore.prefs.onlyMyTopics = false
        store.tag = nil
      }
    } label: {
      Text(lang.pick("Bỏ lọc", "Clear filter"))
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.accent)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    // The 44 pt target reaches past the heading's line without pushing the chips down.
    .padding(.vertical, -14)
    .transition(.opacity)
    .accessibilityIdentifier("chip-all")
  }

  /// "Only my topics", the same preference as in Settings > Interests: the
  /// lists under the brief and All stories keep just the reader's topics. The
  /// switch shows what is in force, so with no topic followed it is off and
  /// cannot be turned on.
  private func onlyMine(_ filter: TodayFilter) -> some View {
    let none = filter.interests.isEmpty
    let isOn = Binding(
      get: { !prefsStore.prefs.topicFilter.isEmpty },
      set: { value in withAnimation(Motion.spring) { prefsStore.prefs.onlyMyTopics = value } })
    return VStack(alignment: .leading, spacing: 0) {
      Toggle(lang.pick("Chỉ chủ đề của tôi", "Only my topics"), isOn: isOn)
        .font(.inter(15, .medium, relativeTo: .body))
        .foregroundStyle(none ? Palette.mutedForeground : Palette.foreground)
        .tint(Palette.signal)
        .frame(minHeight: 44)
        .disabled(none)
        .accessibilityIdentifier("topic-sheet-only-mine")
      caption(
        none
          ? lang.pick("Chọn ít nhất một chủ đề ở trên để bật.", "Pick a topic above to turn this on.")
          : lang.pick(
            "Danh sách tin chỉ hiện chủ đề bạn chọn. Bản tin thì ai cũng thấy như nhau.",
            "Story lists keep only your topics. The brief stays the same for everyone."))
    }
    .padding(.horizontal, Spacing.md)
    .padding(.top, Spacing.xs)
    .padding(.bottom, Spacing.md)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    .padding(.top, Spacing.xs)
  }

  /// The paper of the day and the model releases: pages of their own, not
  /// filters, so they are rows with a chevron, not capsules that look switched off.
  private var dailyPicks: some View {
    VStack(spacing: 0) {
      ForEach(DailyPick.allCases) { pick in
        Button {
          dismiss()
          open(pick.route)
        } label: {
          HStack(spacing: Spacing.md) {
            Image(systemName: pick.symbol)
              .font(.system(size: 16, weight: .medium))
              .frame(width: 24)
              .accessibilityHidden(true)
            Text(pick.title(lang))
              .font(.inter(15, .medium, relativeTo: .body))
              .multilineTextAlignment(.leading)
            Spacer(minLength: Spacing.sm)
            Image(systemName: "chevron.right")
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityHidden(true)
          }
          .foregroundStyle(Palette.foreground)
          .padding(.horizontal, Spacing.md)
          .frame(minHeight: 48)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("daily-pick-\(pick.rawValue)")
        if pick != DailyPick.allCases.last {
          Divider().padding(.leading, Spacing.md + 24 + Spacing.md)
        }
      }
    }
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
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

  private func heading(_ title: String) -> some View {
    Text(title)
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
      .accessibilityAddTraits(.isHeader)
  }

  private func caption(_ text: String) -> some View {
    Text(text)
      .font(.inter(12.5, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .fixedSize(horizontal: false, vertical: true)
  }

  private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      heading(title)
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

  /// A topic or tag capsule with its story count. A topic wears its icon in
  /// its color; picked, the capsule fills. A count of 0 is not drawn and the
  /// capsule is faded (unless picked). The capsule is small; the tap target
  /// around it is 44 pt. `closes` false keeps the sheet open.
  private func chip(
    _ title: String, count: Int? = nil, symbol: String? = nil, tint: TopicColor? = nil, small: Bool = false,
    on: Bool, id: String, closes: Bool = true, change: @escaping () -> Void
  ) -> some View {
    let quiet = !on && count == 0
    return Button {
      if closes {
        choose(change)
      } else {
        withAnimation(Motion.spring) { change() }
      }
    } label: {
      HStack(spacing: 6) {
        if let symbol {
          Image(systemName: symbol)
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(on ? Palette.primaryForeground : tint.map { Palette.topic($0) } ?? Palette.foreground)
            .frame(width: 18)
            .accessibilityHidden(true)
        }
        Text(title)
          .font(.inter(small ? 13 : 14, .medium, relativeTo: small ? .footnote : .subheadline))
          .foregroundStyle(on ? Palette.primaryForeground : Palette.foreground)
        if let count, count > 0 {
          Text(String(count))
            .font(.inter(12, relativeTo: .caption))
            .foregroundStyle(on ? Palette.primaryForeground : Palette.mutedForeground)
        }
      }
      .lineLimit(1)
      .padding(.horizontal, small ? 10 : 12)
      .frame(minHeight: small ? 30 : 36)
      .background(on ? Palette.primary : Palette.muted, in: Capsule())
      .opacity(quiet ? 0.6 : 1)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier(id)
  }
}
