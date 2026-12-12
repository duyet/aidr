import AIDRKit
import SwiftUI

/// The paper of the day (docs/decisions/paper-of-the-day.md): the paper, its
/// explainer in the reader's language drawn as a diagram, links to the paper
/// and the story, and the earlier picks. Read from the content cache first,
/// so it opens offline once loaded.
struct PaperScreen: View {
  /// The pick to show; nil is the newest.
  let date: String?
  let lang: Lang
  /// Today's list when the reader picked Papers in the logo menu: no title or
  /// share button of its own, the bar is Today's.
  var asTimeline = false
  @State private var store = SavedContentStore<PapersPage>.papers()
  @State private var web: StoryLink?
  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  private var paper: PaperOfDay? {
    guard let page = store.value else { return nil }
    return date.map { page.paper(on: $0) } ?? page.papers.first
  }

  var body: some View {
    content
      .background(Palette.background)
      .navigationTitle(asTimeline ? "" : t("Paper trong ngày", "Paper of the day"))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          if !asTimeline, let url = paper?.shareURL(lang) {
            ShareLink(item: url).simultaneousGesture(TapGesture().onEnded { track(.share(.link)) })
          }
        }
      }
      .sheet(item: $web) { link in
        StorySafariView(url: link.url).ignoresSafeArea()
      }
      .task { await store.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await store.load() } }
      }
      // A sideways swipe on a paper's story moves through the other picks' stories.
      .onChange(of: store.value?.papers.map(\.itemId) ?? [], initial: true) { _, ids in
        if !ids.isEmpty { appState.storyIDs = ids }
      }
      .accessibilityIdentifier("paper-screen")
  }

  @ViewBuilder private var content: some View {
    if let page = store.value {
      if let paper {
        ScrollView {
          VStack(alignment: .leading, spacing: 0) {
            if store.refreshFailed {
              OfflineBanner(savedAt: store.savedAt, lang: lang, identifier: "paper-offline-note")
                .padding(.bottom, Spacing.md)
            }
            PaperHeader(paper: paper, lang: lang) { url in
              track(.readOriginal)
              LearnedTaste.shared.record(.open, id: paper.itemId)
              web = StoryLink(url: url)
            }
            if let explainer = paper.explainer(lang) {
              PaperExplainerView(explainer: explainer, lang: lang)
            } else {
              PaperNotReady(lang: lang)
            }
            Text(t(
              "Bản preprint, chưa qua bình duyệt. Toàn văn và hình ảnh thuộc về các tác giả. Sơ đồ do AI;DR vẽ từ phần tóm tắt của mình.",
              "A preprint, not peer reviewed. The full text and figures belong to the authors. AI;DR drew this diagram from its own summary."))
              .font(.inter(12.5, relativeTo: .caption))
              .foregroundStyle(Palette.mutedForeground)
              .padding(.top, Spacing.lg)
              .accessibilityIdentifier("paper-credit")
            PaperRelated(news: paper.relatedNews, models: paper.models, lang: lang) { web = StoryLink(url: $0) }
            PaperArchive(papers: page.earlier(than: paper.date), lang: lang)
            if let catalog = page.catalog {
              PaperCatalogList(catalog: catalog, lang: lang)
            }
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.top, Spacing.sm)
          .padding(.bottom, Spacing.xxl)
        }
        .refreshable { await store.load(force: true) }
      } else {
        ContentUnavailableView {
          Label(t("Không có paper này", "No paper for this day"), systemImage: "doc.text.magnifyingglass")
        } description: {
          Text(t("Ngày này không có paper được chọn.", "No paper was picked on this day."))
        }
        .accessibilityIdentifier("paper-empty")
      }
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.load(force: true) }
    } else {
      // Never an empty view: SwiftUI runs no `.task` on one, so the first load would never start.
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

/// The date and the preprint label, the title, the authors, then the two links.
private struct PaperHeader: View {
  let paper: PaperOfDay
  let lang: Lang
  let openPaper: (URL) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: Spacing.sm) {
        // The pick's own date: most weekends have none, so it is never just "today".
        Text(TodayFormat.dayTitle(paper.date, lang: lang) ?? paper.date)
        Text("Preprint")
          .font(.inter(12, .semibold, relativeTo: .caption))
          .padding(.horizontal, Spacing.sm)
          .padding(.vertical, 3)
          .overlay(Capsule().strokeBorder(Palette.border))
      }
      .font(.inter(13, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
      .accessibilityElement(children: .combine)

      Text(paper.title(lang))
        .font(.headline(25, .semibold, relativeTo: .title))
        .tracking(-0.3)
        .foregroundStyle(Palette.foreground)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("paper-title")
      if let original = paper.originalTitle(lang) {
        Text(original)
          .font(.inter(13.5, relativeTo: .footnote))
          .italic()
          .foregroundStyle(Palette.mutedForeground)
      }
      if let authors = paper.authorLine(lang) {
        Text(authors)
          .font(.inter(14, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityLabel(paper.authors.joined(separator: ", "))
      }

      HStack(spacing: Spacing.sm) {
        if let url = paper.paperURL {
          Button {
            openPaper(url)
          } label: {
            Label(lang.pick("Đọc paper", "Read the paper"), systemImage: "arrow.up.right")
          }
          .buttonStyle(QuietButtonStyle())
          .accessibilityIdentifier("paper-open")
        }
        NavigationLink(value: Route.story(id: paper.itemId)) {
          Label(lang.pick("Tin trên AI;DR", "The story"), systemImage: "newspaper")
        }
        .buttonStyle(QuietButtonStyle())
        .accessibilityIdentifier("paper-story")
      }
      .font(.inter(14, .medium, relativeTo: .subheadline))
      .padding(.top, Spacing.xs)
    }
  }
}

/// The one-line take, then the diagram.
private struct PaperExplainerView: View {
  let explainer: PaperExplainer
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(lang.pick("Tóm tắt một câu", "In one line"))
          .font(.inter(13, .semibold, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
        Text(explainer.tldr)
          .font(.inter(16.5, relativeTo: .body))
          .foregroundStyle(Palette.foreground)
          .fixedSize(horizontal: false, vertical: true)
          .textSelection(.enabled)
      }
      .padding(Spacing.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("paper-tldr")
      .padding(.top, Spacing.lg)

      Text(lang.pick("Tóm tắt trực quan", "Visual summary"))
        .font(.headline(20, .semibold, relativeTo: .title3))
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
        .padding(.top, Spacing.xl)
        .padding(.bottom, Spacing.md)
      PaperDiagram(explainer: explainer, lang: lang)
    }
  }
}

/// The explainer in this language is not written yet. The other language never stands in.
private struct PaperNotReady: View {
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Label(lang.pick("Chưa sẵn sàng", "Not ready yet"), systemImage: "clock")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
      Text(lang.pick(
        "Phần giải thích tiếng Việt cho paper này chưa viết xong. Bạn vẫn có thể đọc paper gốc.",
        "The English explainer for this paper is not written yet. You can still read the paper."))
        .font(.inter(15.5, relativeTo: .body))
        .foregroundStyle(Palette.body)
        .fixedSize(horizontal: false, vertical: true)
    }
    .padding(Spacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("paper-not-ready")
    .padding(.top, Spacing.lg)
  }
}

/// The earlier picks, newest first. Each opens its own paper page.
private struct PaperArchive: View {
  let papers: [PaperOfDay]
  let lang: Lang

  var body: some View {
    if !papers.isEmpty {
      VStack(alignment: .leading, spacing: 0) {
        Text(lang.pick("Các paper trước", "Earlier papers"))
          .font(.headline(20, .semibold, relativeTo: .title3))
          .foregroundStyle(Palette.foreground)
          .accessibilityAddTraits(.isHeader)
          .padding(.top, Spacing.xl)
          .padding(.bottom, Spacing.xs)
        ForEach(Array(papers.enumerated()), id: \.element.id) { index, paper in
          NavigationLink(value: Route.paper(date: paper.date)) {
            HStack(alignment: .firstTextBaseline, spacing: Spacing.md) {
              Text(paper.shortDate(lang))
                .font(.mono(12, weight: .medium))
                .foregroundStyle(Palette.mutedForeground)
                .frame(minWidth: 52, alignment: .leading)
              Text(paper.title(lang))
                .font(.inter(15, .medium, relativeTo: .body))
                .foregroundStyle(Palette.foreground)
                .multilineTextAlignment(.leading)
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
          .buttonStyle(.plain)
          .accessibilityElement(children: .combine)
          .accessibilityIdentifier("paper-archive-\(index + 1)")
          Divider()
        }
      }
    }
  }
}
