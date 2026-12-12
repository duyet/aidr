import AIDRKit
import SwiftUI

/// The AI;DR stories that link or name a paper, then the model releases whose
/// Hugging Face tags cite it. Each part shows only when it has rows. A
/// story with no title in the reader's language is left out, never shown in
/// the other one.
struct PaperRelated: View {
  let news: [PaperStory]
  let models: [PaperModel]
  let lang: Lang
  let openURL: (URL) -> Void

  private var stories: [(story: PaperStory, title: String)] {
    news.compactMap { story in story.title(lang).map { (story, $0) } }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if !stories.isEmpty {
        PaperSectionTitle(text: lang.pick("Tin liên quan", "Related news"))
        ForEach(Array(stories.enumerated()), id: \.element.story.id) { index, row in
          NavigationLink(value: Route.story(id: row.story.id)) {
            PaperRow(title: row.title, detail: nil, symbol: "newspaper")
          }
          .buttonStyle(.plain)
          .accessibilityElement(children: .combine)
          .accessibilityIdentifier("paper-news-\(index + 1)")
          Divider()
        }
      }
      if !models.isEmpty {
        PaperSectionTitle(text: lang.pick("Model dùng paper này", "Models using this paper"))
        ForEach(Array(models.enumerated()), id: \.element.id) { index, model in
          Button {
            if let url = model.webURL { openURL(url) }
          } label: {
            PaperRow(title: model.name, detail: model.org, symbol: "cube.transparent")
          }
          .buttonStyle(.plain)
          .disabled(model.webURL == nil)
          .accessibilityElement(children: .combine)
          .accessibilityIdentifier("paper-model-\(index + 1)")
          Divider()
        }
      }
    }
  }
}

/// Trending papers on Hugging Face, then the other recent Daily Papers.
/// Each opens its own page with its related news and models.
struct PaperCatalogList: View {
  let catalog: PaperCatalog
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      section(
        lang.pick("Đang nổi trên Hugging Face", "Trending on Hugging Face"),
        catalog.trending, id: "paper-trending")
      section(
        lang.pick("Paper mới trên Hugging Face", "New on Hugging Face Papers"),
        catalog.moreRecent, id: "paper-catalog")
    }
  }

  @ViewBuilder private func section(_ title: String, _ papers: [PaperListing], id: String) -> some View {
    if !papers.isEmpty {
      PaperSectionTitle(text: title)
      ForEach(Array(papers.enumerated()), id: \.element.id) { index, paper in
        NavigationLink(value: Route.paperListing(paper)) {
          PaperRow(title: paper.title, detail: detail(paper), symbol: nil)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("\(id)-\(index + 1)")
        Divider()
      }
    }
  }

  /// "Dec 11 · 128 upvotes · 2 stories · 1 model".
  private func detail(_ paper: PaperListing) -> String {
    var parts = [paper.shortDate(lang)]
    if paper.upvotes > 0 { parts.append(lang.pick("\(paper.upvotes) lượt thích", "\(paper.upvotes) upvotes")) }
    let stories = paper.relatedNews.filter { $0.title(lang) != nil }.count
    if stories > 0 { parts.append(lang.pick("\(stories) tin", stories == 1 ? "1 story" : "\(stories) stories")) }
    if !paper.models.isEmpty {
      parts.append(lang.pick("\(paper.models.count) model", paper.models.count == 1 ? "1 model" : "\(paper.models.count) models"))
    }
    return parts.joined(separator: " · ")
  }
}

/// One catalog paper: its title and authors, a link to the paper, then its
/// related news and models.
struct PaperListingScreen: View {
  let paper: PaperListing
  let lang: Lang
  @State private var web: StoryLink?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        HStack(spacing: Spacing.sm) {
          Text(paper.shortDate(lang))
          if paper.upvotes > 0 {
            Text(lang.pick("\(paper.upvotes) lượt thích", "\(paper.upvotes) upvotes"))
          }
          Text("Preprint")
            .font(.inter(12, .semibold, relativeTo: .caption))
            .padding(.horizontal, Spacing.sm)
            .padding(.vertical, 3)
            .overlay(Capsule().strokeBorder(Palette.border))
        }
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .accessibilityElement(children: .combine)

        Text(paper.title)
          .font(.headline(23, .semibold, relativeTo: .title))
          .tracking(-0.3)
          .foregroundStyle(Palette.foreground)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityAddTraits(.isHeader)
          .accessibilityIdentifier("paper-listing-title")
        if let authors = paper.authorLine(lang) {
          Text(authors)
            .font(.inter(14, relativeTo: .subheadline))
            .foregroundStyle(Palette.mutedForeground)
            .accessibilityLabel(paper.authors.joined(separator: ", "))
        }
        if let url = paper.paperURL {
          Button {
            track(.readOriginal)
            web = StoryLink(url: url)
          } label: {
            Label(lang.pick("Đọc paper", "Read the paper"), systemImage: "arrow.up.right")
          }
          .buttonStyle(QuietButtonStyle())
          .font(.inter(14, .medium, relativeTo: .subheadline))
          .padding(.top, Spacing.xs)
          .accessibilityIdentifier("paper-listing-open")
        }
        PaperRelated(news: paper.relatedNews, models: paper.models, lang: lang) { web = StoryLink(url: $0) }
        Text(lang.pick(
          "Bản preprint, chưa qua bình duyệt. Toàn văn và hình ảnh thuộc về các tác giả.",
          "A preprint, not peer reviewed. The full text and figures belong to the authors."))
          .font(.inter(12.5, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
          .padding(.top, Spacing.lg)
      }
      .padding(.horizontal, Spacing.lg)
      .padding(.top, Spacing.sm)
      .padding(.bottom, Spacing.xxl)
    }
    .background(Palette.background)
    .navigationTitle("Paper")
    .navigationBarTitleDisplayMode(.inline)
    .sheet(item: $web) { link in
      StorySafariView(url: link.url).ignoresSafeArea()
    }
    .accessibilityIdentifier("paper-listing-screen")
  }
}

private struct PaperSectionTitle: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.headline(20, .semibold, relativeTo: .title3))
      .foregroundStyle(Palette.foreground)
      .accessibilityAddTraits(.isHeader)
      .padding(.top, Spacing.xl)
      .padding(.bottom, Spacing.xs)
  }
}

private struct PaperRow: View {
  let title: String
  let detail: String?
  let symbol: String?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.md) {
      if let symbol {
        Image(systemName: symbol)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.mutedForeground)
          .frame(width: 18)
          .accessibilityHidden(true)
      }
      VStack(alignment: .leading, spacing: 2) {
        Text(title)
          .font(.inter(15, .medium, relativeTo: .body))
          .foregroundStyle(Palette.foreground)
          .multilineTextAlignment(.leading)
        if let detail {
          Text(detail)
            .font(.inter(12.5, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      Image(systemName: "chevron.right")
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(Palette.mutedForeground)
        .accessibilityHidden(true)
    }
    .padding(.vertical, Spacing.md)
    .frame(minHeight: 44)
    .contentShape(Rectangle())
  }
}
