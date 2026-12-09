import AIDRKit
import SwiftUI

/// What Today shows once the reader's topic choice is applied: the day's
/// stories, the topics and trending tags they offer, and the choice itself. A
/// choice that left the feed on refresh no longer applies.
struct TodayFilter {
  let date: String?
  let stories: [TodayStory]
  let chips: [TodayChip]
  let tags: [TodayChip]
  let category: String?
  let tag: String?
  /// `stories` after the category and the tag.
  let ranked: [TodayStory]

  @MainActor init(store: TodayStore, feed: Feed, lang: Lang, bilingual: Bool) {
    let today = TodayStories.today(feed, lang: lang, bilingual: bilingual)
    let chips = TodayStories.chips(today.stories)
    let tags = TodayStories.tagChips(feed.trending, stories: today.stories)
    let category = chips.first { TodayStories.sameCategory($0.name, store.category) }?.name
    let tag = tags.contains { $0.name == store.tag } ? store.tag : nil
    date = today.date
    stories = today.stories
    self.chips = chips
    self.tags = tags
    self.category = category
    self.tag = tag
    ranked = TodayStories.filter(today.stories, category: category, tag: tag)
  }
}

/// The one menu in Today's bar: what to show (the brief or every story), which
/// topic or trending tag, and how many brief rows. Its label is the topic.
struct TopicMenu: View {
  @Bindable var store: TodayStore
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore

  private var count: Int { store.digestLimit ?? prefsStore.prefs.digestCount }

  var body: some View {
    if let feed = store.feed {
      let filter = TodayFilter(store: store, feed: feed, lang: lang, bilingual: prefsStore.prefs.bilingual)
      let heading = heading(filter)
      Menu {
        Section(lang == .vi ? "Hiển thị" : "Show") {
          item(lang == .vi ? "Bản tin" : "The brief", on: store.mode == .brief, id: "today-mode-brief") {
            withAnimation(Motion.spring) { store.mode = .brief }
          }
          item(lang == .vi ? "Tất cả tin" : "All stories", on: store.mode == .ranked, id: "today-mode-ranked") {
            withAnimation(Motion.spring) { store.mode = .ranked }
          }
        }
        Section(lang == .vi ? "Chủ đề" : "Topics") {
          item(
            lang == .vi ? "Tất cả chủ đề" : "All topics", on: filter.category == nil && filter.tag == nil,
            id: "chip-all"
          ) {
            withAnimation(Motion.spring) {
              store.category = nil
              store.tag = nil
            }
          }
          ForEach(filter.chips) { chip in
            let isOn = TodayStories.sameCategory(filter.category, chip.name)
            item("\(Topic.label(chip.name, lang: lang)) · \(chip.count)", on: isOn, id: "chip-\(chip.name)") {
              withAnimation(Motion.spring) { store.category = isOn ? nil : chip.name }
            }
          }
          ForEach(filter.tags) { chip in
            let isOn = filter.tag == chip.name
            item("#\(chip.name) · \(chip.count)", on: isOn, id: "tag-\(chip.name)") {
              withAnimation(Motion.spring) { store.tag = isOn ? nil : chip.name }
            }
          }
        }
        if store.mode == .brief {
          Section(lang == .vi ? "Số tin" : "Count") {
            ForEach(ReaderPrefs.digestCounts, id: \.self) { value in
              item(String(value), on: value == count, id: "digest-count-\(value)") {
                guard value != count else { return }
                withAnimation(Motion.spring) {
                  store.digestLimit = value
                  if value != prefsStore.prefs.digestCount { prefsStore.prefs.digestCount = value }
                }
              }
            }
          }
        }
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

  /// "All topics", the chosen topic, or the chosen tag.
  private func heading(_ filter: TodayFilter) -> String {
    if let category = filter.category { return Topic.label(category, lang: lang) }
    if let tag = filter.tag { return "#" + tag }
    return lang == .vi ? "Tất cả chủ đề" : "All topics"
  }

  private func item(_ title: String, on: Bool, id: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      if on {
        Label(title, systemImage: "checkmark")
      } else {
        Text(title)
      }
    }
    .accessibilityIdentifier(id)
  }
}
