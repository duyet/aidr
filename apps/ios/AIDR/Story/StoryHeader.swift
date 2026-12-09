import AIDRKit
import SwiftUI

/// The line above the headline, the headline, and the notes under it (a
/// headline with no translation, a saved copy read offline). The headline is big and tight, in New York when the reader picks serif.
/// The headline reads `textLang`, the column on screen; the lines around it
/// read the reader's `lang`.
struct StoryHeader: View {
  let item: Item
  let isComplete: Bool
  let fetchedAt: Date?
  let isOffline: Bool
  let lang: Lang
  let textLang: Lang

  private var headline: StoryHeadline? { StoryDetail.headline(item, lang: textLang) }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      metaLine
      headlineBlock
      notes
    }
  }

  private var metaLine: some View {
    let meta = StoryDetail.meta(item, lang: lang)
    var out = AttributedString()
    if let topic = meta.topic {
      var dot = AttributedString("● ")
      dot.swiftUI.font = .system(size: 8)
      dot.swiftUI.foregroundColor = Palette.topic(meta.topicColor)
      dot.swiftUI.baselineOffset = 1.5
      var name = AttributedString(topic)
      name.swiftUI.font = .inter(11.5, .bold, relativeTo: .caption)
      name.swiftUI.foregroundColor = Palette.foreground
      name.swiftUI.kern = 0.7
      out += dot + name
    }
    if !meta.parts.isEmpty {
      var rest = AttributedString((meta.topic == nil ? "" : "  ·  ") + meta.parts.joined(separator: "  ·  "))
      rest.swiftUI.font = .inter(11.5, .bold, relativeTo: .caption)
      rest.swiftUI.kern = 0.7
      out += rest
    }
    return Text(out)
      .foregroundStyle(Palette.mutedForeground)
      .padding(.bottom, Spacing.md)
      .accessibilityIdentifier("story-meta")
  }

  @ViewBuilder private var headlineBlock: some View {
    if let headline {
      Text(
        StoryKeywordText.attributed(
          headline.text, tags: item.tags, size: 32, base: .semibold, ink: Palette.foreground, style: .title,
          headline: true)
      )
      .tracking(-0.8)
      .lineSpacing(1)
      .fixedSize(horizontal: false, vertical: true)
      .textSelection(.enabled)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier("story-headline")
      .padding(.bottom, Spacing.md)
    }
  }

  private var showsOriginalNotice: Bool { headline?.isOriginal == true }
  private var showsOfflineNote: Bool { isComplete && isOffline && fetchedAt != nil }

  /// No publisher byline and no "updated 4 minutes ago": the page opens on the
  /// headline and the summary. Only what the reader must know stays.
  @ViewBuilder private var notes: some View {
    if showsOriginalNotice || showsOfflineNote {
      VStack(alignment: .leading, spacing: 3) {
        if showsOriginalNotice {
          Text("Tiêu đề gốc tiếng Anh, chưa có bản dịch")
            .font(.inter(12.5, relativeTo: .caption))
            .foregroundStyle(Palette.quietForeground)
        }
        offlineNote
      }
      .padding(.bottom, Spacing.xl)
    } else {
      Spacer().frame(height: Spacing.sm)
    }
  }

  /// "Ngoại tuyến · bản lưu lúc 07:12" on a saved copy, and nothing online.
  @ViewBuilder private var offlineNote: some View {
    if showsOfflineNote, let fetchedAt {
      TimelineView(.everyMinute) { context in
        Text(FreshnessLabel.line(updatedAt: fetchedAt, offline: isOffline, lang: lang, now: context.date) ?? "")
          .font(.inter(12.5, relativeTo: .caption))
          .foregroundStyle(Palette.accent)
          .accessibilityIdentifier("story-freshness")
      }
    }
  }
}
