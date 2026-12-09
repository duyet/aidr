import AIDRKit
import SwiftUI

/// The view and count switches, and the numbered digest rows. A row opens the
/// story it cites; a bullet that cites none opens the day page.
struct DigestSection: View {
  let store: TodayStore
  let feed: Feed
  let lang: Lang
  /// The chips the reader picked: only digest rows about them show.
  let category: String?
  let tag: String?

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @State private var marks: [String: RankMark] = [:]

  var body: some View {
    let prefs = prefsStore.prefs
    let full = TodayDigest.rows(feed, lang: lang, category: nil)
    let order = full.compactMap(\.itemId)
    // "Show more" steps through TodayDigest.steps; until then the reader's count.
    let limit = store.digestLimit ?? prefs.digestCount
    let all = TodayDigest.rows(feed, lang: lang, category: category, tag: tag)
    let rows = Array(all.prefix(limit))
    let thumbs = ThumbURL.digest(feed, lang: lang, base: ThumbSource.base)
    // Vietnamese kickers name the story's category; English ones show its tag.
    let items = lang == .vi ? feed.itemsById : [:]
    VStack(alignment: .leading, spacing: 0) {
      if full.isEmpty {
        Text(lang == .vi ? "Chưa có AI;DR tiếng Việt cho hôm nay." : "No AI;DR for today yet.")
          .font(.inter(14, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .padding(Spacing.lg)
      } else {
        ForEach(rows) { row in
          DigestLink(
            row: row, learned: feed.learnedKeywords, view: prefs.digestView, day: feed.tldr?.date,
            thumb: thumbs[row.rank], mark: row.itemId.flatMap { marks[$0] },
            category: row.itemId.flatMap { items[$0]?.category }, lang: lang, neighbors: order)
            .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .top)))
        }
        if all.count > limit {
          Button {
            withAnimation(Motion.spring) { store.digestLimit = TodayDigest.next(after: limit) }
          } label: {
            Label(lang == .vi ? "Xem thêm" : "Show more", systemImage: "chevron.down")
              .labelStyle(TrailingIconLabelStyle())
              .font(.inter(13.5, .medium, relativeTo: .footnote))
              .foregroundStyle(Palette.accent)
              .frame(minHeight: 44)
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .padding(.horizontal, Spacing.lg)
          .accessibilityIdentifier("digest-more")
        }
      }
    }
    .animation(Motion.spring, value: rows.map(\.rank))
    .onChange(of: order, initial: true) { _, ids in
      marks = RankBoard.marks(list: "digest-\(lang.rawValue)", date: feed.tldr?.date ?? "", ids: ids)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("today-digest")
  }
}

private struct TrailingIconLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 4) {
      configuration.title
      configuration.icon.font(.system(size: 11, weight: .semibold))
    }
  }
}

/// The web's digest switches, in a toolbar menu: 2 rows or 3 rows; 8, 12 or 16
/// items. Both write the reader's preferences.
struct DigestMenu: View {
  let store: TodayStore
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore

  private var views: [(value: ReaderDigestView, symbol: String, label: String, id: String)] {
    [
      (.rows2, "equal", lang == .vi ? "2 dòng" : "2 lines", "digest-view-rows2"),
      (.rows3, "line.3.horizontal", lang == .vi ? "3 dòng" : "3 lines", "digest-view-rows3"),
    ]
  }

  private var count: Int { store.digestLimit ?? prefsStore.prefs.digestCount }

  var body: some View {
    Menu {
      Section(lang == .vi ? "Kiểu AI;DR" : "Digest view") {
        ForEach(views, id: \.id) { option in
          let isOn = prefsStore.prefs.digestView == option.value
          Button {
            guard !isOn else { return }
            withAnimation(Motion.spring) { prefsStore.prefs.digestView = option.value }
          } label: {
            Label(option.label, systemImage: isOn ? "checkmark" : option.symbol)
          }
          .accessibilityIdentifier(option.id)
        }
      }
      Section(lang == .vi ? "Số tin" : "Count") {
        ForEach(ReaderPrefs.digestCounts, id: \.self) { value in
          Button {
            guard value != count else { return }
            withAnimation(Motion.spring) {
              store.digestLimit = value
              if value != prefsStore.prefs.digestCount { prefsStore.prefs.digestCount = value }
            }
          } label: {
            Label(String(value), systemImage: value == count ? "checkmark" : "number")
          }
          .accessibilityIdentifier("digest-count-\(value)")
        }
      }
    } label: {
      Image(systemName: "slider.horizontal.3")
    }
    .accessibilityLabel(lang == .vi ? "Kiểu hiển thị" : "Digest view and count")
    .accessibilityIdentifier("digest-menu")
    .sensoryFeedback(.selection, trigger: count)
  }
}

/// A digest row that opens the first story it cites, or the day page when it cites none.
private struct DigestLink: View {
  let row: DigestRow
  let learned: [String]
  let view: ReaderDigestView
  /// The edition date, yyyy-MM-dd.
  let day: String?
  /// The row's /api/thumb picture, if its story has one.
  let thumb: URL?
  let mark: RankMark?
  /// The cited story's category, for the Vietnamese kicker.
  let category: String?
  let lang: Lang
  /// The digest's stories in order. A digest story can be from the day before,
  /// outside today's ranked list, so the story screen pages through these.
  var neighbors: [String] = []

  @Environment(\.storyOpener) private var opener
  @Environment(AppState.self) private var appState


  private func open() {
    switch row.target(day: day) {
    case .story(let id):
      if neighbors.contains(id) { appState.storyIDs = neighbors }
      opener?.open(.story(id: id))
    case .day(let date): opener?.open(.day(date: date))
    case nil: break
    }
  }

  var body: some View {
    Button {
      open()
    } label: {
      DigestRowView(
        row: row, learned: learned, view: view, thumb: thumb, mark: mark, category: category, lang: lang)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .scrollFade()
    // A bullet that cites no story opens the day page, so it has no preview.
    .storyPeek(id: row.itemId.flatMap { $0.isEmpty ? nil : $0 }, lang: lang, title: row.text, thumbURL: thumb,
      open: { open() })
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier("digest-row-\(row.rank)")
  }
}

struct DigestRowView: View {
  let row: DigestRow
  let learned: [String]
  let view: ReaderDigestView
  var thumb: URL?
  var mark: RankMark?
  var category: String?
  var lang: Lang = .en

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      Text(String(format: "%02d", row.rank))
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.top, 3)
      VStack(alignment: .leading, spacing: 6) {
        Text(attributed)
          .lineSpacing(2)
          // The bullet is the story: three lines unless the reader picked two,
          // and all of it at accessibility sizes.
          .lineLimit(typeSize.isAccessibilitySize ? nil : (view == .rows2 ? 2 : 3))
          .frame(maxWidth: .infinity, alignment: .leading)
        if kicker != nil || mark != nil { meta }
      }
      if thumb != nil {
        StoryPicture(
          url: thumb, boxAspect: 1,
          glyph: TopicGlyph.symbol(forCategory: row.topic), maxPixel: 288, radius: 14
        )
        .frame(width: 64)
      }
    }
    .modifier(RowChrome(topic: row.topicColor, flat: true))
  }

  /// The story's category in the reader's language, as the filter chips and
  /// the story screen name it, with the category's color. Tags are English
  /// slugs and say nothing in Vietnamese, so they are not shown.
  private var kicker: (label: String, color: TopicColor?)? {
    guard let category = category ?? row.category, !category.isEmpty else { return nil }
    guard lang == .en || Topic.isKnownCategory(category) else { return nil }
    return (label: Topic.label(category, lang: lang), color: Topic.color(forCategory: category))
  }

  /// "• ANTHROPIC  New" under the bullet.
  private var meta: some View {
    HStack(spacing: 6) {
      if let kicker {
        Circle()
          .fill(kicker.color.map(Palette.topic) ?? Palette.mutedForeground)
          .frame(width: 6, height: 6)
        // Small caps label: "MODELS", "NGHIÊN CỨU".
        Text(kicker.label.uppercased())
          .font(.mono(11, weight: .medium))
          .tracking(0.8)
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(1)
      }
      if let mark { RankMarkText(mark: mark, lang: lang) }
    }
  }

  private var attributed: AttributedString {
    var out = AttributedString()
    for segment in Highlight.keywords(row.text, tags: row.tags, learned: learned) {
      var piece = AttributedString(segment.text)
      switch segment.kind {
      case .num:
        piece.swiftUI.font = .inter(15, .semibold)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
      case .entity:
        piece.swiftUI.font = .inter(15, .semibold)
        piece.swiftUI.foregroundColor = Palette.keyword(segment.text)
      case nil:
        piece.swiftUI.font = .inter(15)
        piece.swiftUI.foregroundColor = Palette.foreground
      }
      out += piece
    }
    if row.extraCount > 0 {
      var more = AttributedString("  +\(row.extraCount)")
      more.swiftUI.font = .mono(11)
      more.swiftUI.foregroundColor = Palette.mutedForeground
      out += more
    }
    return out
  }
}
