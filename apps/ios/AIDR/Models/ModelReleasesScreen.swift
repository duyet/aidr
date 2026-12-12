import AIDRKit
import SwiftUI

/// The model releases of the last 14 days (apps/web/ALGORITHM.md §8b), by
/// day: family, organization, open weights or API, each model's stated specs,
/// links to the weights or the API page, and the story when there is one. A
/// tap on a release opens that story. Read from the content cache first, so
/// it opens offline once loaded.
struct ModelReleasesScreen: View {
  let lang: Lang
  /// Today's list when the reader picked Models in the logo menu: no title of
  /// its own, the bar is Today's.
  let asTimeline: Bool
  @State private var store: SavedContentStore<ModelReleasesPage>
  @State private var web: StoryLink?
  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  init(lang: Lang, asTimeline: Bool = false) {
    self.lang = lang
    self.asTimeline = asTimeline
    _store = State(initialValue: SavedContentStore<ModelReleasesPage>.models(lang))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    content
      .background(Palette.background)
      .navigationTitle(asTimeline ? "" : t("Model mới", "Model releases"))
      .navigationBarTitleDisplayMode(.inline)
      .sheet(item: $web) { link in
        StorySafariView(url: link.url).ignoresSafeArea()
      }
      .task { await store.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await store.load() } }
      }
      // A sideways swipe on a release's story moves through this screen's stories.
      .onChange(of: store.value?.storyIDs ?? [], initial: true) { _, ids in
        if !ids.isEmpty { appState.storyIDs = ids }
      }
      .accessibilityIdentifier("models-screen")
  }

  @ViewBuilder private var content: some View {
    if let page = store.value {
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          if store.refreshFailed {
            OfflineBanner(savedAt: store.savedAt, lang: lang, identifier: "models-offline-note")
              .padding(.bottom, Spacing.md)
          }
          header(page)
          if page.releases.isEmpty {
            ContentUnavailableView {
              Label(t("Chưa có model mới", "No new models yet"), systemImage: "cube.transparent")
            } description: {
              Text(t(
                "Model mới trong 14 ngày qua sẽ hiện ở đây khi các trang niêm yết công bố.",
                "New models from the last 14 days show here as the listings name them."))
            }
            .padding(.top, Spacing.xxl)
            .accessibilityIdentifier("models-empty")
          }
          ForEach(page.byDay) { day in
            Text(TodayFormat.dayTitle(day.date, lang: lang) ?? day.date)
              .font(.headline(16, .semibold, relativeTo: .headline))
              .foregroundStyle(Palette.foreground)
              .accessibilityAddTraits(.isHeader)
              .padding(.top, Spacing.xl)
              .padding(.bottom, Spacing.sm)
            VStack(spacing: Spacing.md) {
              ForEach(day.releases) { release in
                ModelReleaseCard(release: release, lang: lang) { web = StoryLink(url: $0) }
              }
            }
          }
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.top, Spacing.sm)
        .padding(.bottom, Spacing.xxl)
      }
      .refreshable { await store.load(force: true) }
    } else if store.refreshFailed {
      LoadFailedView(lang: lang, isRetrying: store.isRefreshing) { await store.load(force: true) }
    } else {
      // Never an empty view: SwiftUI runs no `.task` on one, so the first load would never start.
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  private func header(_ page: ModelReleasesPage) -> some View {
    let days = page.days ?? ModelReleasesPage.window
    let count = page.releases.count
    return VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(t(
        "\(days) ngày qua · \(count) bản phát hành",
        "Last \(days) days · \(count) \(count == 1 ? "release" : "releases")"))
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
      Text(t("Model mới ra mắt", "Model releases"))
        .font(.headline(28, .semibold, relativeTo: .title))
        .tracking(-0.4)
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
      Text(t(
        "Thông số là những gì trang niêm yết công bố. Ô trống nghĩa là nguồn chưa nói.",
        "Specs are what each listing states. A missing one means the listing did not say."))
        .font(.inter(14, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("models-header")
  }
}

/// One release on paper: family, organization and kind, then each model with
/// its specs, the links out, and the story. The head and the story line open the story.
private struct ModelReleaseCard: View {
  let release: ModelRelease
  let lang: Lang
  let openLink: (URL) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      opensStory {
        VStack(alignment: .leading, spacing: Spacing.sm) {
          head
          ForEach(release.models) { model in
            VStack(alignment: .leading, spacing: 2) {
              Text(model.name)
                .font(.inter(14.5, .semibold, relativeTo: .subheadline))
                .foregroundStyle(Palette.foreground)
              let specs = model.specs(lang)
              if !specs.isEmpty {
                Text(specs.joined(separator: " · "))
                  .font(.inter(13, relativeTo: .footnote))
                  .foregroundStyle(Palette.mutedForeground)
                  .fixedSize(horizontal: false, vertical: true)
              }
            }
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
      }
      .accessibilityIdentifier("model-release-\(release.id)")
      links
      if let story = release.story {
        Divider()
        NavigationLink(value: Route.story(id: story.id)) {
          HStack(spacing: Spacing.sm) {
            Image(systemName: "newspaper")
              .foregroundStyle(Palette.accent)
              .accessibilityHidden(true)
            // A Vietnamese screen never shows an English headline.
            Text(story.title(in: lang) ?? lang.pick("Đọc tin về model này", "Read the story"))
              .font(.inter(14, .medium, relativeTo: .subheadline))
              .foregroundStyle(Palette.foreground)
              .multilineTextAlignment(.leading)
              .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.right")
              .font(.system(size: 12, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityHidden(true)
          }
          .frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("model-release-story-\(release.id)")
      }
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, 14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
  }

  /// The release's story opens from its head; with no story the head is plain text.
  @ViewBuilder private func opensStory<Content: View>(@ViewBuilder _ label: () -> Content) -> some View {
    if let story = release.story {
      NavigationLink(value: Route.story(id: story.id)) { label() }
        .buttonStyle(.plain)
    } else {
      label().accessibilityElement(children: .combine)
    }
  }

  private var head: some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
      Text(release.family)
        .font(.inter(18, .semibold, relativeTo: .headline))
        .foregroundStyle(Palette.foreground)
      Text(release.org)
        .font(.inter(14, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
      Text(release.kind.label(lang))
        .font(.inter(11.5, .semibold, relativeTo: .caption))
        .foregroundStyle(Palette.foreground)
        .padding(.horizontal, Spacing.sm)
        .padding(.vertical, 3)
        .background(Palette.foreground.opacity(0.08), in: Capsule())
    }
  }

  /// "Weights" for each model on a hub, "API page" for each API listing; one of each kind is enough.
  @ViewBuilder private var links: some View {
    let weights = release.models.lazy.compactMap(\.weightsURL).first
    let api = release.models.lazy.compactMap(\.apiURL).first
    if weights != nil || api != nil {
      HStack(spacing: Spacing.sm) {
        if let weights {
          Button { openLink(weights) } label: {
            Label(lang.pick("Trọng số", "Weights"), systemImage: "arrow.up.right")
          }
          .buttonStyle(QuietButtonStyle())
        }
        if let api {
          Button { openLink(api) } label: {
            Label(lang.pick("Trang API", "API page"), systemImage: "arrow.up.right")
          }
          .buttonStyle(QuietButtonStyle())
        }
      }
      .font(.inter(13.5, .medium, relativeTo: .footnote))
    }
  }
}
