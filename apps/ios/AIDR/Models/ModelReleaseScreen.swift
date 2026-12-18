import AIDRKit
import SwiftUI

/// One model release: who made it and when, every spec its listing states,
/// the benchmark results its own card states, the lab's announcement and its
/// picture when we have them, one X post that names it, every AI;DR story
/// about it, and Compare, which puts it beside another model. A spec or a
/// result the source did not state is left out, and so is a section with
/// nothing left (owner, build 544); nothing is filled in. Reads the same saved
/// page as the timeline, so it opens at once and offline.
struct ModelReleaseScreen: View {
  let id: String
  let lang: Lang
  @State private var timeline: ModelTimeline
  @State private var web: StoryLink?
  @State private var comparing = false
  @Environment(AppState.self) private var appState

  init(id: String, lang: Lang) {
    self.id = id
    self.lang = lang
    _timeline = State(initialValue: ModelTimeline.shared(lang))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
  private var release: ModelRelease? { timeline.page?.release(id: id) }

  var body: some View {
    content
      .background(Palette.background)
      // The family is already the page heading. A bar title repeats it.
      .navigationTitle("")
      .navigationBarTitleDisplayMode(.inline)
      .sheet(item: $web) { link in
        StorySafariView(url: link.url)
      }
      .sheet(isPresented: $comparing) {
        if let page = timeline.page, let release {
          ModelCompareSheet(page: page, release: release, lang: lang)
        }
      }
      .task { await timeline.load() }
      // A sideways swipe on one of its stories moves through this release's stories.
      .onChange(of: release?.storyIDs ?? [], initial: true) { _, ids in
        if !ids.isEmpty { appState.storyIDs = ids }
      }
  }

  @ViewBuilder private var content: some View {
    if let release {
      ScrollView {
        VStack(alignment: .leading, spacing: Spacing.xl) {
          head(release)
          if let summary = release.summary {
            Text(summary)
              .font(.inter(15, relativeTo: .subheadline))
              .foregroundStyle(Palette.foreground)
              .fixedSize(horizontal: false, vertical: true)
              .accessibilityIdentifier("model-summary")
          }
          gallery(release)
          actions(release)
          if release.models.contains(where: { !$0.publishedSpecRows(lang).isEmpty }) { specs(release) }
          charts(release)
          if release.models.contains(where: { !$0.scores.isEmpty }) == false,
            release.models.contains(where: { !$0.benchmarks.isEmpty })
          {
            benchmarks(release)
          }
          stories(release)
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.top, Spacing.md)
        .padding(.bottom, Spacing.xxl)
      }
    } else if timeline.page != nil {
      ContentUnavailableView {
        Label(t("Không còn trong danh sách", "No longer listed"), systemImage: "cube.transparent")
      } description: {
        Text(t("Bản phát hành này không có trong danh sách đã tải.", "This release is not in the list you loaded."))
      }
      .accessibilityIdentifier("model-release-gone")
    } else if timeline.first.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: timeline.first.isRefreshing) { await timeline.load(force: true) }
    } else {
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  private func head(_ release: ModelRelease) -> some View {
    HStack(alignment: .center, spacing: Spacing.md) {
      ProviderMark(org: release.org, logoURL: release.logoURL, size: 56, isDecorative: true)
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(release.family)
          .font(.headline(24, .semibold, relativeTo: .title2))
          .tracking(-0.3)
          .foregroundStyle(Palette.foreground)
          .fixedSize(horizontal: false, vertical: true)
        // The kind badge sits at the end of the line, and drops under it only when the line is full.
        FlowLayout(spacing: Spacing.sm, lineSpacing: Spacing.xs) {
          Text("\(release.org) · \(TodayFormat.dayTitle(release.date, lang: lang) ?? release.date)")
            .font(.inter(13.5, relativeTo: .footnote))
            .foregroundStyle(Palette.mutedForeground)
          ModelKindBadge(kind: release.kind)
          if let reasoning = release.reasoning {
            Text(reasoning.label)
              .font(.inter(13.5, .medium, relativeTo: .footnote))
              .foregroundStyle(Palette.foreground)
              .padding(.horizontal, Spacing.sm)
              .padding(.vertical, 3)
              .background(Palette.foreground.opacity(0.08), in: Capsule())
              .accessibilityIdentifier("model-reasoning")
          }
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .accessibilityIdentifier("model-release-head")
  }

  /// One picture stays full width. Several sit in a strip that fits the screen, each opening its post.
  @ViewBuilder private func gallery(_ release: ModelRelease) -> some View {
    let shots = release.shots
    if shots.isEmpty {
      EmptyView()
    } else if shots.count == 1, case .web(let credit) = shots[0].credit {
      AnnouncementPicture(imageURL: shots[0].imageURL, creditURL: credit, caption: t(
        "Ảnh từ bài công bố", "Picture from the lab's announcement")) { web = StoryLink(url: $0) }
    } else {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: Spacing.sm) {
            ForEach(shots) { shot in
              GalleryShot(shot: shot) { web = StoryLink(url: $0) }
            }
          }
        }
        .accessibilityIdentifier("model-gallery")
        Text(t("Ảnh từ bài công bố và các tin liên quan", "Pictures from the announcement and related posts"))
          .font(.inter(12.5, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
      }
    }
  }

    /// Compare first, then the links out: the lab's announcement, one X post, "Weights", "API page" and "AnyRouter".
  private func actions(_ release: ModelRelease) -> some View {
    FlowLayout(spacing: Spacing.sm, lineSpacing: Spacing.xs) {
      Button { comparing = true } label: {
        Label(t("So sánh", "Compare"), systemImage: "arrow.left.arrow.right")
      }
      .accessibilityIdentifier("model-compare")
      ForEach(ModelLinks.links(for: release)) { link in
        Button { web = StoryLink(url: link.url) } label: {
          HStack(spacing: Spacing.xs) {
            ModelLinkLogo(link: link)
            Text(link.title(lang))
          }
        }
        .accessibilityLabel(link.accessibilityLabel(lang))
        .accessibilityIdentifier("model-\(link.kind.rawValue)-link")
      }
    }
    .buttonStyle(QuietButtonStyle(compact: true))
    .font(.inter(13.5, .medium, relativeTo: .footnote))
  }

  private func specs(_ release: ModelRelease) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      ModelSectionTitle(text: t("Thông số", "Specs"))
      ForEach(release.models) { model in
        let rows = model.publishedSpecRows(lang)
        if !rows.isEmpty {
          ModelFactTable(
            title: release.models.count > 1 ? model.name : nil, rows: rows,
            identifier: "model-specs-\(model.key)")
        }
      }
      ModelFootnote(text: t(
        "Thông số là những gì trang niêm yết công bố.",
        "Specs are what each listing states."))
    }
  }

  @ViewBuilder private func charts(_ release: ModelRelease) -> some View {
    if let page = timeline.page, let focus = release.models.first(where: { !$0.scores.isEmpty }) {
      let series = ModelChartMath.series(focus: focus, release: release, page: page)
      let bars = ModelChartMath.bars(series, defs: page.benchmarkDefs)
      if !bars.isEmpty {
        ModelScoreChart(bars: Array(bars.prefix(8 * max(series.count, 1))), models: series, lang: lang)
      }
      if let benchmark = focus.scores.first(where: { $0.source == "aa" })?.benchmark ?? focus.scores.first?.benchmark {
        let local = ModelChartMath.localPareto(series, defs: page.benchmarkDefs)?.points ?? []
        // Card scores use the same benchmark ids. Ask for the Pareto chart even when this page has no second price.
        ModelParetoView(
          benchmark: benchmark,
          label: page.benchmarkDefs.first { $0.id == benchmark }?.label ?? benchmark,
          local: local,
          highlight: Set(series.map(\.key)),
          focusKey: focus.key,
          lang: lang)
      }
    }
  }

  private func benchmarks(_ release: ModelRelease) -> some View {
    let tested = release.models.filter { !$0.benchmarks.isEmpty }
    return VStack(alignment: .leading, spacing: Spacing.sm) {
      ModelSectionTitle(text: "Benchmark")
      ForEach(tested) { model in
        ModelFactTable(
          title: release.models.count > 1 ? model.name : nil,
          rows: model.benchmarks.map { ModelSpecRow(id: $0.id, label: $0.label, value: ModelSpecFormat.score($0.value)) },
          identifier: "model-benchmarks-\(model.key)")
      }
      ModelFootnote(text: t(
        "Số liệu do chính thẻ model công bố. AI;DR không tự chấm.",
        "Numbers are the ones the model's own card states. AI;DR runs no tests."))
    }
  }

  private func stories(_ release: ModelRelease) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      ModelSectionTitle(text: t("Tin liên quan", "Related stories"))
      if release.stories.isEmpty {
        Text(t("AI;DR chưa có tin nào về model này.", "No AI;DR story about this model yet."))
          .font(.inter(14, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("model-stories-empty")
      } else {
        VStack(spacing: 0) {
          ForEach(release.stories) { story in
            if story.id != release.stories.first?.id { Divider() }
            NavigationLink(value: Route.story(id: story.id)) {
              HStack(spacing: Spacing.sm) {
                // A Vietnamese screen never shows an English headline.
                Text(story.title(in: lang) ?? t("Đọc tin về model này", "Read the story"))
                  .font(.inter(14.5, .medium, relativeTo: .subheadline))
                  .foregroundStyle(Palette.foreground)
                  .multilineTextAlignment(.leading)
                  .frame(maxWidth: .infinity, alignment: .leading)
                // The story's picture, as on the Today rows. No picture: no box, the row stays text.
                if let thumb = story.thumbURL(base: ThumbSource.base) {
                  StoryPicture(url: thumb, boxAspect: 1, maxPixel: 288, radius: Radius.picture)
                    .frame(width: 64)
                    .accessibilityHidden(true)
                }
                Image(systemName: "chevron.right")
                  .font(.system(size: 12, weight: .semibold))
                  .foregroundStyle(Palette.quietForeground)
                  .accessibilityHidden(true)
              }
              .padding(.vertical, Spacing.sm)
              .frame(minHeight: 48)
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            // A row with a picture says so in its identifier, so a UI test can tell the two layouts apart.
            .accessibilityIdentifier(
              story.thumbURL(base: ThumbSource.base) == nil ? "model-release-story-\(story.id)" : "model-release-story-thumb-\(story.id)")
          }
        }
        .padding(.horizontal, Spacing.lg)
        .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
      }
    }
  }
}

/// The logo on a link pill, 16 pt: AnyRouter's bundled mark, or the favicon of the site the link opens.
/// The pill's own label names it for VoiceOver, so the logo itself is hidden.
private struct ModelLinkLogo: View {
  static let size: CGFloat = 16
  let link: ModelLink

  var body: some View {
    Group {
      switch link.logo {
      case .asset(let name):
        SourceMarkView(mark: SourceMark(id: link.logoName.lowercased(), name: link.logoName, asset: name), size: Self.size)
      case .favicon(let url):
        FaviconView(url: url, size: Self.size)
      }
    }
    .accessibilityHidden(true)
  }
}

/// A small rounded favicon, loaded through the app's image pipeline (memory and disk cache). A neutral globe
/// stands in while it loads and when it fails.
private struct FaviconView: View {
  let url: URL
  let size: CGFloat

  @State private var image: UIImage?

  var body: some View {
    Group {
      if let image {
        Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
      } else {
        Image(systemName: "globe")
          .font(.system(size: size * 0.8, weight: .regular))
          .foregroundStyle(Palette.quietForeground)
      }
    }
    .frame(width: size, height: size)
    .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
    .task(id: url) {
      let pipeline = ImagePipeline.shared
      if let hit = pipeline.cached(url, maxPixel: ImagePipeline.logo) {
        image = hit.image
        return
      }
      let loaded = await pipeline.load(url, maxPixel: ImagePipeline.logo)
      if Task.isCancelled { return }
      withAnimation(Motion.fade) { image = loaded?.image }
    }
  }
}

struct ModelSectionTitle: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.headline(17, .semibold, relativeTo: .headline))
      .foregroundStyle(Palette.foreground)
      .accessibilityAddTraits(.isHeader)
  }
}

struct ModelFootnote: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.inter(12.5, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .fixedSize(horizontal: false, vertical: true)
  }
}

/// The lab announcement's picture. Hidden when the file does not load, so a dead CDN is not a box.
/// One picture in the release strip. A fixed height, so a tall file cannot push the page. The tap opens the post.
private struct GalleryShot: View {
  let shot: ReleaseShot
  let openWeb: (URL) -> Void
  @State private var picture: PipelineImage?

  var body: some View {
    Group {
      switch shot.credit {
      case .web(let url):
        Button { openWeb(url) } label: { card }
      case .story(let id):
        NavigationLink(value: Route.story(id: id)) { card }
      }
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Picture")
    .task(id: shot.imageURL) { await load() }
  }

  private var card: some View {
    Group {
      if let picture, !picture.isBlank {
        Image(uiImage: picture.image).resizable().scaledToFill()
      } else {
        Palette.muted
      }
    }
    .frame(height: 168)
    .containerRelativeFrame(.horizontal) { width, _ in max(200, width * 0.78) }
    .clipped()
    .clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
  }

  private func load() async {
    let pipeline = ImagePipeline.shared
    if let hit = pipeline.cached(shot.imageURL, maxPixel: ImagePipeline.row) {
      picture = hit
      return
    }
    let loaded = await pipeline.load(shot.imageURL, maxPixel: ImagePipeline.row)
    if Task.isCancelled { return }
    if let loaded, !loaded.isBlank { picture = loaded }
  }
}

private struct AnnouncementPicture: View {
  let imageURL: URL
  let creditURL: URL
  let caption: String
  let open: (URL) -> Void

  @State private var picture: PipelineImage?
  @State private var failed = false

  var body: some View {
    if failed {
      EmptyView()
    } else {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Button { open(creditURL) } label: {
          Group {
            if let picture, !picture.isBlank {
              Image(uiImage: picture.image).resizable().scaledToFit()
            } else {
              Palette.muted
            }
          }
          .frame(maxWidth: .infinity)
          .aspectRatio(picture.map { $0.aspect > 0 ? $0.aspect : 1.91 } ?? 1.91, contentMode: .fit)
          .background(Palette.muted)
          .clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(caption)
        .accessibilityIdentifier("model-announcement-image")
        Button { open(creditURL) } label: {
          Text(caption)
            .font(.inter(12.5, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .multilineTextAlignment(.leading)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("model-announcement-credit")
      }
      .task(id: imageURL) { await load() }
    }
  }

  private func load() async {
    let pipeline = ImagePipeline.shared
    if let hit = pipeline.cached(imageURL, maxPixel: ImagePipeline.card) {
      picture = hit
      return
    }
    let loaded = await pipeline.load(imageURL, maxPixel: ImagePipeline.card)
    if Task.isCancelled { return }
    if let loaded, !loaded.isBlank {
      picture = loaded
    } else {
      failed = true
    }
  }
}

/// Label and value rows on paper. Callers pass only rows that have a value.
private struct ModelFactTable: View {
  let title: String?
  let rows: [ModelSpecRow]
  let identifier: String

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let title {
        Text(title)
          .font(.inter(14.5, .semibold, relativeTo: .subheadline))
          .foregroundStyle(Palette.foreground)
          .padding(.top, Spacing.md)
          .padding(.bottom, Spacing.xs)
      }
      ForEach(rows) { row in
        if row.id != rows.first?.id { Divider() }
        HStack(alignment: .firstTextBaseline, spacing: Spacing.md) {
          Text(row.label)
            .font(.inter(14, relativeTo: .subheadline))
            .foregroundStyle(Palette.mutedForeground)
            .frame(maxWidth: .infinity, alignment: .leading)
          Text(row.value ?? "")
            .font(.inter(14, .semibold, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
            .multilineTextAlignment(.trailing)
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .combine)
      }
    }
    .padding(.horizontal, Spacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier(identifier)
  }
}
