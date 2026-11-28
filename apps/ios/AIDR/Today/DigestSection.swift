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

  var body: some View {
    let prefs = prefsStore.prefs
    // "Show more" steps through TodayDigest.steps; until then the reader's count.
    let limit = store.digestLimit ?? prefs.digestCount
    let all = TodayDigest.rows(feed, lang: lang, category: category, tag: tag)
    let rows = Array(all.prefix(limit))
    let thumbs = ThumbURL.digest(feed, lang: lang, base: ThumbSource.base)
    VStack(alignment: .leading, spacing: 0) {
      if TodayDigest.rows(feed, lang: lang, category: nil).isEmpty {
        Text(lang == .vi ? "Chưa có AI;DR tiếng Việt cho hôm nay." : "No AI;DR for today yet.")
          .font(.inter(14, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .padding(Spacing.lg)
      } else {
        DigestControls(store: store, lang: lang)
          .padding(.horizontal, Spacing.lg)
          .padding(.bottom, Spacing.xs)
        ForEach(rows) { row in
          DigestLink(
            row: row, learned: feed.learnedKeywords, view: prefs.digestView, day: feed.tldr?.date,
            thumb: thumbs[row.rank])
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

/// The web's digest switches: images, 2 rows or 3 rows; 8, 12 or 16 items.
/// Both write the reader's preferences.
private struct DigestControls: View {
  let store: TodayStore
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore

  var body: some View {
    HStack(spacing: Spacing.md) {
      SegmentedPills(
        options: [
          PillOption(value: ReaderDigestView.image, symbol: "photo", label: lang == .vi ? "Có ảnh" : "With images", id: "digest-view-image"),
          PillOption(value: .rows2, symbol: "equal", label: lang == .vi ? "2 dòng" : "2 lines", id: "digest-view-rows2"),
          PillOption(value: .rows3, symbol: "line.3.horizontal", label: lang == .vi ? "3 dòng" : "3 lines", id: "digest-view-rows3"),
        ],
        selection: Binding(
          get: { prefsStore.prefs.digestView },
          set: { value in
            guard value != prefsStore.prefs.digestView else { return }
            prefsStore.prefs.digestView = value
          }))
      SegmentedPills(
        options: ReaderPrefs.digestCounts.map {
          PillOption(value: $0, text: String($0), label: String($0), id: "digest-count-\($0)")
        },
        selection: Binding(
          get: { store.digestLimit ?? prefsStore.prefs.digestCount },
          set: { value in
            guard value != (store.digestLimit ?? prefsStore.prefs.digestCount) else { return }
            store.digestLimit = value
            if value != prefsStore.prefs.digestCount { prefsStore.prefs.digestCount = value }
          }))
      Spacer(minLength: 0)
    }
  }
}

struct PillOption<Value: Hashable>: Identifiable {
  let value: Value
  var symbol: String?
  var text: String?
  let label: String
  let id: String

  init(value: Value, symbol: String? = nil, text: String? = nil, label: String, id: String) {
    self.value = value
    self.symbol = symbol
    self.text = text
    self.label = label
    self.id = id
  }
}

/// A small capsule with one selectable pill per option. The selected pill
/// slides to the new choice.
struct SegmentedPills<Value: Hashable>: View {
  let options: [PillOption<Value>]
  @Binding var selection: Value

  @Namespace private var space

  var body: some View {
    HStack(spacing: 2) {
      ForEach(options) { option in
        let isOn = option.value == selection
        Button {
          withAnimation(Motion.spring) { selection = option.value }
        } label: {
          Group {
            if let symbol = option.symbol {
              Image(systemName: symbol).font(.system(size: 13, weight: .medium))
            } else if let text = option.text {
              Text(text).font(.inter(13, .medium, relativeTo: .footnote)).monospacedDigit()
            }
          }
          .foregroundStyle(isOn ? Palette.primaryForeground : Palette.mutedForeground)
          .frame(minWidth: 36, minHeight: 30)
          .background {
            if isOn { Capsule().fill(Palette.primary).matchedGeometryEffect(id: "selected", in: space) }
          }
          .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(option.label)
        .accessibilityIdentifier(option.id)
        .accessibilityAddTraits(isOn ? .isSelected : [])
      }
    }
    .padding(2)
    .background(Palette.muted, in: Capsule())
    .sensoryFeedback(.selection, trigger: selection)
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

  @Environment(\.storyOpener) private var opener

  private var origin: String { "digest-\(row.itemId ?? "day-\(row.rank)")" }

  var body: some View {
    Button {
      switch row.target(day: day) {
      case .story(let id): opener?.open(.story(id: id), origin)
      case .day(let date): opener?.open(.day(date: date), origin)
      case nil: break
      }
    } label: {
      DigestRowView(row: row, learned: learned, view: view, thumb: thumb, zoomID: origin)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .scrollFade()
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
  var zoomID = ""

  var body: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      Text(String(format: "%02d", row.rank))
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.top, 2)
      Text(attributed)
        .lineSpacing(2)
        .lineLimit(view == .rows2 ? 2 : 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .zoomSourceUnless(view == .image, zoomID)
      if view == .image {
        StoryPicture(
          url: thumb, boxAspect: 1, topic: row.topicColor,
          glyph: TopicGlyph.symbol(forCategory: row.topic), maxPixel: 288
        )
        .frame(width: 72)
        .zoomSource(zoomID)
      }
    }
    .modifier(RowChrome(topic: row.topicColor))
  }

  private var attributed: AttributedString {
    var out = AttributedString()
    if let topic = row.topic {
      var dot = AttributedString("● ")
      dot.swiftUI.font = .system(size: 8)
      dot.swiftUI.foregroundColor = row.topicColor.map(Palette.topic) ?? Palette.mutedForeground
      dot.swiftUI.baselineOffset = 1.5
      var label = AttributedString(topic.uppercased() + "  ")
      label.swiftUI.font = .mono(11, weight: .medium)
      label.swiftUI.foregroundColor = Palette.mutedForeground
      label.swiftUI.kern = 0.8
      out += dot + label
    }
    for segment in Highlight.keywords(row.text, tags: row.tags, learned: learned) {
      var piece = AttributedString(segment.text)
      switch segment.kind {
      case .num:
        piece.swiftUI.font = .inter(15, .semibold)
        piece.swiftUI.foregroundColor = Palette.keywordNumber
      case .entity:
        piece.swiftUI.font = .inter(15, .semibold)
        piece.swiftUI.foregroundColor = Palette.keywordEntity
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
