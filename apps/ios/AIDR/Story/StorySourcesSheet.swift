import AIDRKit
import SwiftUI

/// The story's sources as a plain list: the article and the `source` rows,
/// then "+ N more" for supporting posts and discussion threads. A tap opens
/// the link in Safari.
struct StorySourcesView: View {
  let main: [StorySourceRow]
  let more: [StorySourceRow]
  let lang: Lang
  let open: (URL) -> Void

  @State private var showMore = false

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(lang == .vi ? "NGUỒN" : "SOURCES")
        .font(.inter(12, .bold, relativeTo: .caption))
        .tracking(0.9)
        .foregroundStyle(Palette.mutedForeground)
        .padding(.bottom, Spacing.xs)
      ForEach(main) { row in
        SourceLine(row: row, lang: lang, open: open)
      }
      if !more.isEmpty {
        if showMore {
          ForEach(more) { row in
            SourceLine(row: row, lang: lang, open: open)
              .transition(.opacity.combined(with: .move(edge: .top)))
          }
        }
        Button {
          withAnimation(Motion.spring) { showMore.toggle() }
        } label: {
          HStack(spacing: 6) {
            Text(
              showMore
                ? (lang == .vi ? "Thu gọn" : "Show fewer")
                : (lang == .vi ? "+ \(more.count) nguồn khác" : "+ \(more.count) more"))
              .font(.inter(13.5, .medium, relativeTo: .subheadline))
              .foregroundStyle(Palette.accent)
            Image(systemName: "chevron.down")
              .font(.system(size: 11, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .rotationEffect(.degrees(showMore ? 180 : 0))
          }
          .frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("story-more-sources")
      }
    }
    .frame(maxWidth: 620, alignment: .leading)
    .accessibilityIdentifier("story-sources")
  }
}

/// One source: a small initial, the outlet with its host on the same line,
/// and the quote under it when there is one. A hairline separates the rows.
private struct SourceLine: View {
  let row: StorySourceRow
  let lang: Lang
  let open: (URL) -> Void

  var body: some View {
    Button {
      if let url = row.url { open(url) }
    } label: {
      HStack(alignment: .top, spacing: Spacing.sm + 2) {
        Text(String(row.label.drop { $0 == "@" }.prefix(1)).uppercased())
          .font(.inter(11, .semibold, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
          .frame(width: 22, height: 22)
          .background(Palette.muted, in: Circle())
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 3) {
          title
          if let quote = row.quote {
            Text("“\(quote)”")
              .font(.inter(13.5, relativeTo: .subheadline))
              .foregroundStyle(Palette.body)
              .lineSpacing(2)
              .lineLimit(3)
              .multilineTextAlignment(.leading)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        if row.url != nil {
          Image(systemName: "arrow.up.right")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(Palette.mutedForeground)
            .padding(.top, 5)
        }
      }
      .padding(.vertical, 10)
      .overlay(alignment: .bottom) {
        Rectangle().fill(Palette.border).frame(height: 0.5)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .disabled(row.url == nil)
  }

  /// "hn · aws.amazon.com  DISCUSSION"
  private var title: some View {
    var out = AttributedString(row.label)
    out.swiftUI.font = .inter(14.5, .semibold, relativeTo: .subheadline)
    out.swiftUI.foregroundColor = Palette.foreground
    if let host = row.host, host != row.label {
      var rest = AttributedString("  \(host)")
      rest.swiftUI.font = .inter(13, relativeTo: .footnote)
      rest.swiftUI.foregroundColor = Palette.mutedForeground
      out += rest
    }
    if let role {
      var tag = AttributedString("  \(role)")
      tag.swiftUI.font = .mono(9.5, weight: .semibold)
      tag.swiftUI.foregroundColor = Palette.mutedForeground
      out += tag
    }
    return Text(out).lineLimit(1)
  }

  private var role: String? {
    switch row.kind {
    case "support": lang == .vi ? "HỖ TRỢ" : "SUPPORT"
    case "discussion": lang == .vi ? "THẢO LUẬN" : "DISCUSSION"
    default: nil
    }
  }
}
