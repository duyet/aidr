import AIDRKit
import SwiftUI

/// The story's sources as cards: the article and the `source` rows, then
/// "+ N more" for supporting posts and discussion threads. A tap opens the
/// link in Safari.
struct StorySourcesView: View {
  let main: [StorySourceRow]
  let more: [StorySourceRow]
  let topic: TopicColor
  let lang: Lang
  let open: (URL) -> Void

  @State private var showMore = false

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm + 2) {
      Text(lang == .vi ? "NGUỒN" : "SOURCES")
        .font(.inter(12, .bold, relativeTo: .caption))
        .tracking(0.9)
        .foregroundStyle(Palette.mutedForeground)
        .padding(.bottom, 2)
      ForEach(main) { row in
        SourceCard(row: row, topic: topic, lang: lang, open: open)
      }
      if !more.isEmpty {
        Button {
          withAnimation(Motion.spring) { showMore.toggle() }
        } label: {
          HStack {
            Text(lang == .vi ? "+ \(more.count) nguồn khác" : "+ \(more.count) more")
              .font(.inter(13.5, .medium, relativeTo: .subheadline))
              .foregroundStyle(Palette.accent)
            Spacer()
            Image(systemName: "chevron.down")
              .font(.system(size: 12, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .rotationEffect(.degrees(showMore ? 180 : 0))
          }
          .frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("story-more-sources")
        if showMore {
          ForEach(more) { row in
            SourceCard(row: row, topic: topic, lang: lang, open: open)
              .transition(.opacity.combined(with: .move(edge: .top)))
          }
        }
      }
    }
    .frame(maxWidth: 620, alignment: .leading)
    .accessibilityIdentifier("story-sources")
  }
}

private struct SourceCard: View {
  let row: StorySourceRow
  let topic: TopicColor
  let lang: Lang
  let open: (URL) -> Void

  var body: some View {
    Button {
      if let url = row.url { open(url) }
    } label: {
      HStack(alignment: .top, spacing: Spacing.md) {
        avatar
        VStack(alignment: .leading, spacing: 4) {
          HStack(spacing: 6) {
            Text(row.label)
              .font(.inter(14.5, .semibold, relativeTo: .subheadline))
              .foregroundStyle(Palette.foreground)
            if let role {
              Text(role)
                .font(.mono(9.5, weight: .semibold))
                .tracking(0.8)
                .foregroundStyle(Palette.mutedForeground)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .overlay(Capsule().strokeBorder(Palette.border, lineWidth: 0.75))
            }
          }
          if let host = row.host, host != row.label {
            Text(host)
              .font(.inter(12.5, relativeTo: .caption))
              .foregroundStyle(Palette.mutedForeground)
          }
          if let quote = row.quote {
            Text("“\(quote)”")
              .font(.inter(14, relativeTo: .subheadline))
              .foregroundStyle(Palette.body)
              .lineSpacing(3)
              .lineLimit(4)
              .multilineTextAlignment(.leading)
              .padding(.top, 2)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        if row.url != nil {
          Image(systemName: "arrow.up.right")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Palette.mutedForeground)
            .padding(.top, 3)
        }
      }
      .padding(14)
      .background { RowBackground(topic: topic, radius: 16) }
      .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .disabled(row.url == nil)
  }

  /// The first letter of the outlet or author on a topic wash.
  private var avatar: some View {
    Text(String(row.label.drop { $0 == "@" }.prefix(1)).uppercased())
      .font(.inter(14, .semibold, relativeTo: .subheadline))
      .foregroundStyle(Palette.topic(topic))
      .frame(width: 34, height: 34)
      .background(Palette.muted, in: Circle())
      .overlay(Circle().strokeBorder(Palette.border, lineWidth: 0.5))
      .accessibilityHidden(true)
  }

  private var role: String? {
    switch row.kind {
    case "support": lang == .vi ? "HỖ TRỢ" : "SUPPORT"
    case "discussion": lang == .vi ? "THẢO LUẬN" : "DISCUSSION"
    default: nil
    }
  }
}
