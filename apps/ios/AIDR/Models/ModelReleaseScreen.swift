import AIDRKit
import SwiftUI

/// One model release: who made it and when, every spec its listing states,
/// the benchmark results its own card states, every AI;DR story about it,
/// and Compare, which puts it beside another model. A spec or a result the
/// source did not state is left out, and so is a section with nothing left
/// (owner, build 544); nothing is filled in. Reads the same saved page as the
/// timeline, so it opens at once and offline.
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
      .navigationTitle(release?.family ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .sheet(item: $web) { link in
        StorySafariView(url: link.url).ignoresSafeArea()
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
          actions(release)
          if release.models.contains(where: { !$0.publishedSpecRows(lang).isEmpty }) { specs(release) }
          if release.models.contains(where: { !$0.benchmarks.isEmpty }) { benchmarks(release) }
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
        Text("\(release.org) · \(TodayFormat.dayTitle(release.date, lang: lang) ?? release.date)")
          .font(.inter(13.5, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .fixedSize(horizontal: false, vertical: true)
        ModelKindBadge(kind: release.kind)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .accessibilityIdentifier("model-release-head")
  }

  /// Compare first, then the links out: one "Official post", "Weights", "API page" and "AnyRouter" are enough.
  private func actions(_ release: ModelRelease) -> some View {
    let weights = release.models.lazy.compactMap(\.weightsURL).first
    let api = release.models.lazy.compactMap(\.apiURL).first
    let anyrouter = release.models.lazy.compactMap(\.anyrouterURL).first
    let announcement = release.models.lazy.compactMap(\.announcementURL).first
    let buttons = Group {
      Button { comparing = true } label: {
        Label(t("So sánh", "Compare"), systemImage: "arrow.left.arrow.right")
      }
      .accessibilityIdentifier("model-compare")
      if let announcement {
        Button { web = StoryLink(url: announcement) } label: {
          Label(t("Bài công bố", "Official post"), systemImage: "arrow.up.right")
        }
        .accessibilityIdentifier("model-announcement-link")
      }
      if let weights {
        Button { web = StoryLink(url: weights) } label: {
          Label(t("Trọng số", "Weights"), systemImage: "arrow.up.right")
        }
        .accessibilityIdentifier("model-weights-link")
      }
      if let api {
        Button { web = StoryLink(url: api) } label: {
          Label(t("Trang API", "API page"), systemImage: "arrow.up.right")
        }
        .accessibilityIdentifier("model-api-link")
      }
      if let anyrouter {
        // A brand name: the same in both languages.
        Button { web = StoryLink(url: anyrouter) } label: {
          Label("AnyRouter", systemImage: "arrow.up.right")
        }
        .accessibilityIdentifier("model-anyrouter-link")
      }
    }
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) { buttons }
      VStack(alignment: .leading, spacing: 0) { buttons }
    }
    .buttonStyle(QuietButtonStyle())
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
            .accessibilityIdentifier("model-release-story-\(story.id)")
          }
        }
        .padding(.horizontal, Spacing.lg)
        .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
      }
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
