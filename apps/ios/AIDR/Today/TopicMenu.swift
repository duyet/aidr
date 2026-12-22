import AIDRKit
import SwiftUI

extension TodayFilter {
  @MainActor init(store: TodayStore, feed: Feed, lang: Lang, prefs: ReaderPrefs) {
    self.init(
      feed: feed, lang: lang, bilingual: prefs.bilingual, interests: prefs.interests, only: prefs.topicFilter,
      tag: store.tag, hidden: LearnedTaste.shared.hidden, extra: store.filterItems,
      length: prefs.summaryLength)
  }
}

struct TopicMenu: View {
  let store: TodayStore
  let lang: Lang
  @Binding var isPresented: Bool
  /// A window narrower than the narrowest iPhone (`TodayBarLayout`): the button is the topic's symbol alone, so the
  /// logo menu keeps its mark and name instead of being squeezed down to a bare chevron.
  var iconOnly = false

  @Environment(ReaderPrefsStore.self) private var prefsStore

  /// The bar gives its items what is left of the screen after the logo and Settings, and iOS moves an item that does
  /// not fit into the "More" overflow. The name is cut at this width and the bar's text keeps one size at every text
  /// size, as UIKit's bar items do, with the Large Content Viewer for readers on accessibility sizes. So the button
  /// fits an iPhone 375 pt wide whatever the topic is called. `Font.inter` cannot be capped here: it bakes the system
  /// size into a point size, which `.dynamicTypeSize` does not change (AX5 pushed both items into "More").
  static let nameWidth: CGFloat = 88
  static func barFont(_ size: CGFloat, _ weight: Font.Weight, design: Font.Design) -> Font {
    .system(size: size, weight: weight, design: design)
  }

  var body: some View {
    if let feed = store.feed {
      let filter = TodayFilter(store: store, feed: feed, lang: lang, prefs: prefsStore.prefs)
      let heading = heading(filter)
      Button {
        isPresented = true
      } label: {
        Group {
          if iconOnly {
            Image(systemName: symbol(filter))
              .font(.system(size: 17, weight: .medium))
              .frame(minWidth: 44, minHeight: 44)
              .accessibilityHidden(true)
          } else {
            HStack(spacing: 4) {
              Text(heading)
                .font(Self.barFont(15, .medium, design: ReaderStyle.current.bodyFont.design))
                .lineLimit(1)
                .minimumScaleFactor(0.85)
                .capped(to: Self.nameWidth)
              Image(systemName: "chevron.down")
                .font(.system(size: 11, weight: .semibold))
                .accessibilityHidden(true)
            }
          }
        }
        .foregroundStyle(Palette.foreground)
      }
      .accessibilityShowsLargeContentViewer {
        Image(systemName: symbol(filter))
        Text(heading)
      }
      .accessibilityLabel(heading)
      .accessibilityIdentifier("topic-menu")
      .sensoryFeedback(.selection, trigger: heading)
      .sensoryFeedback(.selection, trigger: store.mode)
    }
  }

  /// The topic's own symbol for one followed topic, the tag's hash for a tag, else the generic topics icon.
  private func symbol(_ filter: TodayFilter) -> String {
    if filter.only.count == 1, let topic = filter.only.first { return topic.symbol }
    if filter.only.isEmpty, filter.tag != nil { return "number" }
    return "square.grid.2x2"
  }

  private func heading(_ filter: TodayFilter) -> String {
    if !filter.only.isEmpty { return InterestsSettingsScreen.summary(filter.only, lang: lang) }
    if let tag = filter.tag { return "#" + tag }
    return lang == .vi ? "Chủ đề" : "All topics"
  }
}

/// Lays out its one child at its own width, but no wider than `cap`, so a long name truncates and a short one keeps
/// its natural width. The bar proposes no width, which a plain `frame(maxWidth:)` would not cut.
private struct CappedWidth: Layout {
  let cap: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let child = subviews.first else { return .zero }
    let natural = child.sizeThatFits(.unspecified).width
    let width = min(natural, cap, proposal.width ?? .infinity)
    return child.sizeThatFits(ProposedViewSize(width: width, height: proposal.height))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(
      at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: bounds.height))
  }
}

private extension View {
  func capped(to width: CGFloat) -> some View { CappedWidth(cap: width) { self } }
}

struct TopicSheet: View {
  let store: TodayStore
  let feed: Feed
  let lang: Lang
  let open: (Route) -> Void

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.dismiss) private var dismiss
  @State private var moreTopics = false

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

  private func topicsCaption(_ filter: TodayFilter) -> String {
    let n = filter.stories.count
    return lang.pick(
      "\(n) tin trong bản tin và hôm nay. Tin về chủ đề bạn chọn được đưa lên trước. Chủ đề mờ chưa có tin hôm nay.",
      "\(n) \(n == 1 ? "story" : "stories") in the brief and today. Stories on the topics you pick move up. Faded topics have none today.")
  }

  private func topics(_ filter: TodayFilter) -> some View {
    let offer = TodayStories.offeredInterests(filter.counts, followed: filter.interests)
    return VStack(alignment: .leading, spacing: 0) {
      FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
        ForEach(offer.shown) { topicChip($0, filter) }
      }
      if !offer.more.isEmpty {
        moreTopicsRow
        if moreTopics {
          FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
            ForEach(offer.more) { topicChip($0, filter) }
          }
          .transition(.opacity)
        }
      }
    }
  }

  private func topicChip(_ interest: ReaderInterest, _ filter: TodayFilter) -> some View {
    chip(
      interest.title(lang), count: filter.counts[interest] ?? 0, symbol: interest.symbol, tint: interest.color,
      on: filter.interests.contains(interest), id: "chip-\(interest.rawValue)", closes: false
    ) {
      prefsStore.prefs.interests.formSymmetricDifference([interest])
      if prefsStore.prefs.interests.isEmpty { prefsStore.prefs.onlyMyTopics = false }
    }
  }

  private var moreTopicsRow: some View {
    Button {
      withAnimation(Motion.spring) { moreTopics.toggle() }
    } label: {
      HStack(spacing: 6) {
        Text(lang.pick("Thêm chủ đề", "More topics"))
          .font(.inter(13.5, .medium, relativeTo: .footnote))
        Image(systemName: "chevron.down")
          .font(.system(size: 11, weight: .semibold))
          .rotationEffect(.degrees(moreTopics ? 180 : 0))
          .accessibilityHidden(true)
      }
      .foregroundStyle(Palette.accent)
      .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityValue(moreTopics ? lang.pick("Đã mở", "Expanded") : lang.pick("Đã thu gọn", "Collapsed"))
    .accessibilityIdentifier("topics-more")
  }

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
    .padding(.vertical, -14)
    .transition(.opacity)
    .accessibilityIdentifier("chip-all")
  }

  private func onlyMine(_ filter: TodayFilter) -> some View {
    let none = filter.interests.isEmpty
    let isOn = Binding(
      get: { !prefsStore.prefs.topicFilter.isEmpty },
      set: { value in withAnimation(Motion.spring) { prefsStore.prefs.onlyMyTopics = value } })
    return VStack(alignment: .leading, spacing: 0) {
      Toggle(lang.pick("Chỉ chủ đề của tôi", "Only my topics"), isOn: isOn)
        .font(.inter(15, .medium, relativeTo: .body))
        .foregroundStyle(none ? Palette.mutedForeground : Palette.foreground)
        .tint(Palette.accent)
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
