import AIDRKit
import SwiftUI

/// The story's sources in a sheet: the article and the `source` rows, then
/// the supporting posts and discussion threads under their own heading. A tap
/// opens the link in Safari over the sheet, so closing it comes back here.
struct StorySourcesSheet: View {
  let main: [StorySourceRow]
  let more: [StorySourceRow]
  let lang: Lang

  @State private var web: StoryLink?
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(main) { row in
            SourceLine(row: row, lang: lang, open: open)
          }
          if !more.isEmpty {
            Text(lang == .vi ? "BÀI LIÊN QUAN VÀ THẢO LUẬN" : "MORE POSTS AND DISCUSSION")
              .font(.inter(12, .bold, relativeTo: .caption))
              .tracking(0.9)
              .foregroundStyle(Palette.mutedForeground)
              .padding(.top, Spacing.xl)
              .padding(.bottom, Spacing.xs)
              .accessibilityAddTraits(.isHeader)
            ForEach(more) { row in
              SourceLine(row: row, lang: lang, open: open)
            }
          }
        }
        .padding(.horizontal, Spacing.xl - 4)
        .padding(.bottom, Spacing.xl)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-sources")
      }
      .background(Palette.background)
      .navigationTitle(lang == .vi ? "Nguồn" : "Sources")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(lang == .vi ? "Xong" : "Done") { dismiss() }
            .accessibilityIdentifier("story-sources-done")
        }
      }
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .fullScreenCover(item: $web) { link in
      StorySafariView(url: link.url).ignoresSafeArea()
    }
  }

  private func open(_ url: URL) { web = StoryLink(url: url) }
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
    .accessibilityIdentifier("story-source-\(row.id)")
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
