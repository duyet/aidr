import AIDRKit
import SwiftUI

struct PaperScreen: View {
  let date: String?
  let lang: Lang
  var asTimeline = false
  @State private var store = SavedContentStore<PapersPage>.papers()
  @State private var web: StoryLink?
  @State private var reader: PaperPDFTarget?
  /// The paper's own language, like the news page. Nil follows the app language.
  @State private var textChoice: Lang?
  @State private var scrolled = false
  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  private var textLang: Lang { textChoice ?? lang }

  private var paper: PaperOfDay? {
    guard let page = store.value else { return nil }
    return date.map { page.paper(on: $0) } ?? page.papers.first
  }

  var body: some View {
    content
      .background(Palette.background)
      .navigationTitle(asTimeline ? "" : "Paper of the day")
      .navigationBarTitleDisplayMode(.inline)
      .aidrClearTopBar()
      .toolbar {
        if !asTimeline {
          // The bar has no background, so the title leaves before the page runs under it.
          ToolbarItem(placement: .principal) {
            Text("Paper of the day")
              .font(.headline)
              .foregroundStyle(Palette.foreground)
              .opacity(scrolled ? 0 : 1)
              .animation(.easeOut(duration: 0.15), value: scrolled)
          }
        }
        ToolbarItem(placement: .topBarTrailing) {
          if !asTimeline, let url = paper?.shareURL(lang) {
            ShareLink(item: url).simultaneousGesture(TapGesture().onEnded { track(.share(.link)) })
          }
        }
      }
      .sheet(item: $web) { link in
        StorySafariView(url: link.url)
      }
      .fullScreenCover(item: $reader) { target in
        PaperPDFScreen(target: target, lang: lang)
      }
      .task { await store.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await store.load() } }
      }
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
            PaperHeader(
              paper: paper, lang: lang, textLang: textLang,
              chooseLanguage: { textChoice = $0 },
              didRead: {
                track(.readOriginal)
                LearnedTaste.shared.record(.open, id: paper.itemId)
              },
              openReader: { reader = PaperPDFTarget(pdfURL: $0, title: paper.title(lang)) },
              openWeb: { web = StoryLink(url: $0) })
            if paper.explainer(textLang) == nil {
              PaperNotReady(
                lang: lang, pdfURL: paper.pdfURL, paperURL: paper.paperURL,
                didRead: {
                  track(.readOriginal)
                  LearnedTaste.shared.record(.open, id: paper.itemId)
                },
                openReader: { reader = PaperPDFTarget(pdfURL: $0, title: paper.title(lang)) },
                openWeb: { web = StoryLink(url: $0) })
            }
            if let finding = paper.finding(textLang) {
              PaperFindingView(finding: finding, lang: textLang)
                .padding(.top, Spacing.xl)
            }
            PaperArchive(papers: page.earlier(than: paper.date), lang: lang)
          }
          .padding(.horizontal, Spacing.lg)
          .padding(.top, Spacing.sm)
          .padding(.bottom, Spacing.xxl)
          .aidrReadingColumn()
        }
        .refreshable { await store.load(force: true) }
        .onScrollGeometryChange(for: Bool.self) { geometry in
          geometry.contentOffset.y + geometry.contentInsets.top > 4
        } action: { _, moved in
          scrolled = moved
        }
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
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

private struct PaperHeader: View {
  let paper: PaperOfDay
  let lang: Lang
  let textLang: Lang
  let chooseLanguage: (Lang) -> Void
  let didRead: () -> Void
  let openReader: (URL) -> Void
  let openWeb: (URL) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      PaperThumbView(spec: paper.thumb, maxPixel: ImagePipeline.card)
        .frame(maxWidth: .infinity)
        .accessibilityIdentifier("paper-hero")
      HStack(spacing: Spacing.md) {
        PaperLanguageSwitch(shown: textLang, choose: chooseLanguage)
        Spacer(minLength: 0)
      }
      .padding(.top, Spacing.sm)
      HStack(spacing: Spacing.sm) {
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

      Text(paper.title(textLang))
        .font(.headline(25, .semibold, relativeTo: .title))
        .tracking(-0.3)
        .foregroundStyle(Palette.foreground)
        .fixedSize(horizontal: false, vertical: true)
        .textSelection(.enabled)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("paper-title")
      if let authors = paper.authorLine(lang) {
        Text(authors)
          .font(.inter(14, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
          .textSelection(.enabled)
          .accessibilityLabel(paper.authors.joined(separator: ", "))
      }
      if let summary = paper.summary(textLang) {
        PaperAbstract(
          summary: summary,
          full: paper.fullSummary(textLang) ?? summary,
          fromExplainer: paper.explainer(textLang) != nil,
          lang: lang)
          .id("\(paper.id)-\(textLang.rawValue)")
      }

      PaperActions(
        paperURL: paper.paperURL, pdfURL: paper.pdfURL, lang: lang, identifier: "paper",
        didRead: didRead, openReader: openReader, openWeb: openWeb
      ) {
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

/// A paper abstract set like a preprint: the short line first, the full text
/// behind Read more, both in the language on the page. Hold the text to copy it.
private struct PaperAbstract: View {
  let summary: String
  let full: String
  let fromExplainer: Bool
  let lang: Lang
  @State private var expanded = false
  @State private var shownHeight: CGFloat = 0
  @State private var wholeHeight: CGFloat = 0

  /// The line limit hides part of the summary at this width and text size.
  private var isCut: Bool { wholeHeight > shownHeight + 1 }

  private var text: some View {
    Text(expanded ? full : summary)
      .font(.headline(16.5, .regular, relativeTo: .body))
      .foregroundStyle(Palette.body)
      .lineSpacing(3)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text("Abstract")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
      text
        .lineLimit(expanded ? nil : 4)
        .fixedSize(horizontal: false, vertical: true)
        .textSelection(.enabled)
        .accessibilityIdentifier(fromExplainer ? "paper-tldr" : "paper-abstract-text")
        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }, action: { shownHeight = $0 })
        // Same width as the whole copy behind it, so both wrap at the same words.
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(alignment: .topLeading) {
          text
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self, of: { $0.size.height }, action: { wholeHeight = $0 })
            .hidden()
            .accessibilityHidden(true)
        }
      if expanded || isCut || full != summary {
        Button {
          expanded.toggle()
        } label: {
          Text(expanded ? lang.pick("Thu gọn", "Show less") : lang.pick("Đọc thêm", "Read more"))
            .font(.inter(14, .semibold, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
            .frame(minHeight: 44, alignment: .leading)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("paper-abstract-more")
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.top, Spacing.sm)
  }
}

private struct PaperLanguageSwitch: View {
  let shown: Lang
  let choose: (Lang) -> Void

  var body: some View {
    HStack(spacing: 2) {
      segment(.vi, "Tiếng Việt")
      segment(.en, "English")
    }
    .padding(2)
    .background(Palette.muted, in: Capsule())
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("paper-language")
  }

  private func segment(_ column: Lang, _ title: String) -> some View {
    let on = shown == column
    return Button {
      choose(column)
    } label: {
      Text(title)
        .font(.inter(12, .semibold, relativeTo: .caption))
        .foregroundStyle(on ? Palette.foreground : Palette.mutedForeground)
        .padding(.horizontal, Spacing.sm)
        .frame(minHeight: 28)
        .background {
          if on {
            Capsule().fill(Palette.background).shadow(color: .black.opacity(0.08), radius: 2, y: 1)
          }
        }
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier("paper-lang-\(column.rawValue)")
  }
}

private struct PaperNotReady: View {
  let lang: Lang
  let pdfURL: URL?
  let paperURL: URL?
  let didRead: () -> Void
  let openReader: (URL) -> Void
  let openWeb: (URL) -> Void

  private var canOpen: Bool { pdfURL != nil || paperURL != nil }

  var body: some View {
    Group {
      if canOpen {
        Button(action: open) { face }
          .buttonStyle(PressableRowStyle())
      } else {
        face
      }
    }
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(canOpen ? .isButton : AccessibilityTraits())
    .accessibilityIdentifier("paper-not-ready")
    .padding(.top, Spacing.lg)
  }

  private var face: some View {
    HStack(alignment: .center, spacing: Spacing.sm) {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Label(lang.pick("Chưa sẵn sàng", "Not ready yet"), systemImage: "clock")
          .font(.inter(13, .semibold, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
        Text(lang.pick(
          "Phần giải thích tiếng Việt cho paper này chưa viết xong. Bạn vẫn có thể đọc paper gốc.",
          "The English explainer for this paper is not written yet. You can still read the paper."))
          .font(.inter(15.5, relativeTo: .body))
          .foregroundStyle(Palette.body)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if canOpen {
        Image(systemName: "chevron.right")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityHidden(true)
      }
    }
    .padding(Spacing.lg)
    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    .contentShape(Rectangle())
  }

  private func open() {
    didRead()
    if let pdfURL {
      openReader(pdfURL)
    } else if let paperURL {
      openWeb(paperURL)
    }
  }
}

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
            HStack(alignment: .center, spacing: Spacing.md) {
              Text(paper.shortDate(lang))
                .font(.mono(12, weight: .medium))
                .foregroundStyle(Palette.mutedForeground)
                .frame(minWidth: 52, alignment: .leading)
              Text(paper.title(lang))
                .font(.inter(15, .medium, relativeTo: .body))
                .foregroundStyle(Palette.foreground)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
              PaperThumbView(spec: paper.thumb)
                .frame(width: 72)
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
