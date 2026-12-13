import AIDRKit
import SwiftUI
import UIKit

struct ModelReleasesScreen: View {
  let lang: Lang
  let asTimeline: Bool
  @State private var store: SavedContentStore<ModelReleasesPage>
  @Environment(\.scenePhase) private var scenePhase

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
      .task { await store.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await store.load() } }
      }
      .accessibilityIdentifier("models-screen")
  }

  @ViewBuilder private var content: some View {
    if let page = store.value {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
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
              .font(.inter(13, .semibold, relativeTo: .footnote))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityAddTraits(.isHeader)
              .padding(.top, Spacing.lg)
              .padding(.bottom, Spacing.xs)
            ForEach(day.releases) { release in
              ModelTimelineRow(
                release: release, lang: lang,
                isFirst: release.id == day.releases.first?.id, isLast: release.id == day.releases.last?.id)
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
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  private func header(_ page: ModelReleasesPage) -> some View {
    let days = page.days ?? ModelReleasesPage.window
    let count = page.releases.count
    return VStack(alignment: .leading, spacing: 2) {
      Text(t("Model mới ra mắt", "Model releases"))
        .font(.headline(24, .semibold, relativeTo: .title2))
        .tracking(-0.3)
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
      Text(t(
        "\(days) ngày qua · \(count) bản phát hành",
        "Last \(days) days · \(count) \(count == 1 ? "release" : "releases")"))
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("models-header")
  }
}

private struct ModelTimelineRow: View {
  let release: ModelRelease
  let lang: Lang
  /// The rail starts at the day's first dot and ends at its last.
  let isFirst: Bool
  let isLast: Bool

  var body: some View {
    NavigationLink(value: Route.modelRelease(id: release.id)) {
      HStack(spacing: Spacing.md) {
        rail
        ProviderMark(org: release.org, logoURL: release.logoURL, size: 32)
        VStack(alignment: .leading, spacing: 1) {
          Text(release.family)
            .font(.inter(16, .semibold, relativeTo: .body))
            .foregroundStyle(Palette.foreground)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
          Text(release.byline(lang))
            .font(.inter(12.5, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(1)
        }
        .padding(.vertical, Spacing.sm)
        Spacer(minLength: Spacing.sm)
        ModelKindBadge(kind: release.kind, lang: lang)
        Image(systemName: "chevron.right")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.quietForeground)
          .accessibilityHidden(true)
      }
      .frame(minHeight: 52)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel("\(release.family), \(release.byline(lang)), \(release.kind.label(lang))")
    .accessibilityIdentifier("model-release-\(release.id)")
  }

  private var rail: some View {
    ZStack {
      VStack(spacing: 0) {
        Rectangle().fill(isFirst ? Color.clear : Palette.border)
        Rectangle().fill(isLast ? Color.clear : Palette.border)
      }
      .frame(width: 1.5)
      Circle().fill(Palette.mutedForeground).frame(width: 7, height: 7)
    }
    .frame(width: 12)
    .frame(maxHeight: .infinity)
    .accessibilityHidden(true)
  }
}

/// "Open weights" or "API", small.
struct ModelKindBadge: View {
  let kind: ModelKind
  let lang: Lang

  var body: some View {
    Text(kind.label(lang))
      .font(.inter(11, .semibold, relativeTo: .caption2))
      .foregroundStyle(Palette.foreground)
      .lineLimit(1)
      .padding(.horizontal, Spacing.sm)
      .padding(.vertical, 3)
      .background(Palette.foreground.opacity(0.08), in: Capsule())
  }
}

/// An organization's mark: its logo on a white tile, or its two letters on its own colour
/// (`ProviderMonogram`) while the logo loads, when it fails, and when the organization has none.
/// The tile is white in light and dark alike, with a hairline, so a black mark still reads at night.
/// `isDecorative` hides the mark from VoiceOver where the organization's name is read beside it.
struct ProviderMark: View {
  let org: String
  var logoURL: URL?
  var size: CGFloat = 32
  var isDecorative = false

  @State private var logo: UIImage?

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size > 40 ? Radius.picture : Radius.mark, style: .continuous)
    Group {
      if let logo {
        Color.white
          .overlay {
            Image(uiImage: logo)
              .resizable()
              .interpolation(.high)
              .scaledToFit()
              .padding(size * 0.16)
          }
          .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
      } else {
        monogram
      }
    }
    .frame(width: size, height: size)
    .clipShape(shape)
    .task(id: logoURL) { await load() }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(org)
    .accessibilityAddTraits(.isImage)
    .accessibilityHidden(isDecorative)
  }

  private var monogram: some View {
    let mark = ProviderMonogram(org: org)
    return Text(mark.letters)
      .font(.system(size: size * 0.42, weight: .semibold, design: .rounded))
      .foregroundStyle(Palette.monogramInk)
      .frame(width: size, height: size)
      .background(Palette.monogram(mark.tone))
  }

  private func load() async {
    guard let logoURL else {
      logo = nil
      return
    }
    let pipeline = ImagePipeline.shared
    if let hit = pipeline.cached(logoURL, maxPixel: ImagePipeline.logo) {
      logo = hit.image
      return
    }
    let loaded = await pipeline.load(logoURL, maxPixel: ImagePipeline.logo)
    if Task.isCancelled { return }
    withAnimation(Motion.fade) { logo = loaded?.image }
  }
}
