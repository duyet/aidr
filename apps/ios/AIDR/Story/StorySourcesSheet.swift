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
            Text(lang == .vi ? "Bài liên quan và thảo luận" : "More posts and discussion")
              .font(.inter(13, .semibold, relativeTo: .footnote))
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

/// One source: the publisher's mark, the name with the publisher or host on
/// the same line, and the quote under it when there is one. A hairline
/// separates the rows.
private struct SourceLine: View {
  let row: StorySourceRow
  let lang: Lang
  let open: (URL) -> Void

  var body: some View {
    Button {
      if let url = row.url { open(url) }
    } label: {
      HStack(alignment: .top, spacing: Spacing.sm + 2) {
        SourceMarkView(mark: mark, size: 20)
          .padding(.top, 1)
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

  /// The row's publisher; a row with no link gets a letter tile from its label.
  private var mark: SourceMark {
    SourceMarks.mark(host: row.host) ?? SourceMark(id: row.label, name: row.label, asset: nil)
  }

  /// The name first, then who published it: "The Verge  theverge.com",
  /// "@alibaba_qwen  X", "hn  Hacker News  Discussion".
  private var names: (first: String, second: String?) {
    let known = row.host != nil && mark.name != row.host
    if row.label == row.host { return (mark.name, known ? row.host : nil) }
    let second = known ? mark.name : row.host
    return (row.label, second == row.label ? nil : second)
  }

  private var title: some View {
    var out = AttributedString(names.first)
    out.swiftUI.font = .inter(14.5, .semibold, relativeTo: .subheadline)
    out.swiftUI.foregroundColor = Palette.foreground
    if let host = names.second {
      var rest = AttributedString("  \(host)")
      rest.swiftUI.font = .inter(13, relativeTo: .footnote)
      rest.swiftUI.foregroundColor = Palette.mutedForeground
      out += rest
    }
    if let role {
      var tag = AttributedString("  \(role)")
      tag.swiftUI.font = .inter(11.5, .semibold, relativeTo: .caption)
      tag.swiftUI.foregroundColor = Palette.mutedForeground
      out += tag
    }
    return Text(out).lineLimit(1)
  }

  private var role: String? {
    switch row.kind {
    case "support": lang == .vi ? "Hỗ trợ" : "Support"
    case "discussion": lang == .vi ? "Thảo luận" : "Discussion"
    default: nil
    }
  }
}
