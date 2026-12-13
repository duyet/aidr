import AIDRKit
import SwiftUI
import UIKit

struct ModelReleasesScreen: View {
  let lang: Lang
  let asTimeline: Bool
  @State private var timeline: ModelTimeline
  @AppStorage(SettingsKey.modelsFilter) private var filterName = ModelReleaseFilter.all.rawValue
  @Environment(\.scenePhase) private var scenePhase

  init(lang: Lang, asTimeline: Bool = false) {
    self.lang = lang
    self.asTimeline = asTimeline
    _timeline = State(initialValue: ModelTimeline.shared(lang))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
  private var filter: ModelReleaseFilter { ModelReleaseFilter(rawValue: filterName) ?? .all }

  var body: some View {
    content
      .background(Palette.background)
      .navigationTitle(asTimeline ? "" : t("Model mới", "Model releases"))
      .navigationBarTitleDisplayMode(.inline)
      .onChange(of: filterName, initial: true) { timeline.select(filter) }
      .task(id: timeline.filter) { await timeline.load() }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await timeline.load() } }
      }
      .accessibilityIdentifier("models-screen")
  }

  @ViewBuilder private var content: some View {
    if let page = timeline.page {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if timeline.first.refreshFailed {
            OfflineBanner(savedAt: timeline.first.savedAt, lang: lang, identifier: "models-offline-note")
              .padding(.bottom, Spacing.md)
          }
          header(page)
          filterBar
          if page.releases.isEmpty { empty }
          ForEach(page.byMonth) { month in
            Text(month.title(lang))
              .font(.headline(19, .semibold, relativeTo: .title3))
              .foregroundStyle(Palette.foreground)
              .accessibilityAddTraits(.isHeader)
              .accessibilityIdentifier("models-month-\(month.id)")
              .padding(.top, Spacing.xl)
            ForEach(month.days) { day in
              Text(TodayFormat.dayTitle(day.date, lang: lang) ?? day.date)
                .font(.inter(13, .semibold, relativeTo: .footnote))
                .foregroundStyle(Palette.mutedForeground)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, Spacing.md)
                .padding(.bottom, Spacing.xs)
              ForEach(day.releases) { release in
                ModelTimelineRow(
                  release: release, lang: lang, showsFlagship: filter != .flagship,
                  isFirst: release.id == day.releases.first?.id, isLast: release.id == day.releases.last?.id)
              }
            }
          }
          if page.nextBefore != nil { showMore }
          if let credit = page.credit { creditLine(credit) }
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.top, Spacing.sm)
        .padding(.bottom, Spacing.xxl)
      }
      .refreshable { await timeline.load(force: true) }
    } else {
      VStack(spacing: 0) {
        filterBar.padding(.horizontal, Spacing.lg)
        if timeline.first.refreshFailed {
          LoadFailedView(lang: lang, isRetrying: timeline.first.isRefreshing) { await timeline.load(force: true) }
        } else {
          ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
      }
    }
  }

  private func header(_ page: ModelReleasesPage) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(t("Model mới ra mắt", "Model releases"))
        .font(.headline(24, .semibold, relativeTo: .title2))
        .tracking(-0.3)
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
      if let subtitle = page.historySubtitle(lang) {
        Text(subtitle)
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
      }
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("models-header")
  }

  private var filterBar: some View {
    HStack(spacing: 2) {
      ForEach(ModelReleaseFilter.allCases) { option in
        let selected = option == filter
        Button { filterName = option.rawValue } label: {
          Text(option.label(lang))
            .font(.inter(14, .semibold))
            .foregroundStyle(selected ? Palette.primaryForeground : Palette.foreground)
            .padding(.horizontal, Spacing.lg)
            .padding(.vertical, 7)
            .background(selected ? Palette.primary : Color.clear, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("models-filter-\(option.rawValue)")
      }
    }
    .padding(3)
    .background(Palette.muted, in: Capsule())
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.top, Spacing.md)
  }

  @ViewBuilder private var empty: some View {
    if filter == .all {
      ContentUnavailableView {
        Label(t("Chưa có model mới", "No new models yet"), systemImage: "cube.transparent")
      } description: {
        Text(t(
          "Model mới sẽ hiện ở đây khi các trang niêm yết công bố.",
          "New models show here as the listings name them."))
      }
      .padding(.top, Spacing.xxl)
      .accessibilityIdentifier("models-empty")
    } else {
      ContentUnavailableView {
        Label(
          t("Chưa có bản phát hành nào khớp bộ lọc này.", "No releases match this filter yet."),
          systemImage: "line.3.horizontal.decrease.circle")
      }
      .padding(.top, Spacing.xxl)
      .accessibilityIdentifier("models-empty")
    }
  }

  private var showMore: some View {
    VStack(spacing: Spacing.sm) {
      if timeline.moreFailed {
        Text(t("Không tải thêm được. Thử lại nhé.", "Couldn't load more. Try again."))
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("models-more-error")
      }
      Button { Task { await timeline.loadMore() } } label: {
        HStack(spacing: Spacing.sm) {
          if timeline.isLoadingMore { ProgressView() }
          Text(t("Xem thêm", "Show more"))
            .font(.inter(14.5, .semibold, relativeTo: .subheadline))
        }
      }
      .buttonStyle(QuietButtonStyle())
      .accessibilityIdentifier("models-show-more")
    }
    .frame(maxWidth: .infinity)
    .padding(.top, Spacing.xl)
  }

  @ViewBuilder private func creditLine(_ credit: ModelCredit) -> some View {
    let text = Text(credit.line(lang))
    Group {
      if let url = credit.link {
        Link(destination: url) { text.underline() }
          .tint(Palette.mutedForeground)
      } else {
        text
      }
    }
    .font(.inter(12.5, relativeTo: .caption))
    .foregroundStyle(Palette.mutedForeground)
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .padding(.top, Spacing.lg)
    .accessibilityIdentifier("models-credit")
  }
}

private struct ModelTimelineRow: View {
  let release: ModelRelease
  let lang: Lang
  let showsFlagship: Bool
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
            .font(.inter(16, release.flagship ? .bold : .semibold, relativeTo: .body))
            .foregroundStyle(Palette.foreground)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
          HStack(spacing: Spacing.xs) {
            Text(release.byline(lang))
              .font(.inter(12.5, relativeTo: .caption))
              .foregroundStyle(Palette.mutedForeground)
              .lineLimit(1)
            if badged { FlagshipBadge(lang: lang) }
          }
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
    .accessibilityLabel(
      ([release.family, release.byline(lang), release.kind.label(lang)] + (badged ? [ModelReleaseFilter.flagship.label(lang)] : []))
        .joined(separator: ", "))
    .accessibilityIdentifier("model-release-\(release.id)")
  }

  private var badged: Bool { release.flagship && showsFlagship }

  private var rail: some View {
    ZStack {
      VStack(spacing: 0) {
        Rectangle().fill(isFirst ? Color.clear : Palette.border)
        Rectangle().fill(isLast ? Color.clear : Palette.border)
      }
      .frame(width: 1.5)
      Circle().fill(release.flagship ? Palette.signal : Palette.mutedForeground).frame(width: 7, height: 7)
    }
    .frame(width: 12)
    .frame(maxHeight: .infinity)
    .accessibilityHidden(true)
  }
}

/// "Flagship" or "Chủ lực", small, on the signal wash.
private struct FlagshipBadge: View {
  let lang: Lang

  var body: some View {
    Text(ModelReleaseFilter.flagship.label(lang))
      .font(.inter(10.5, .semibold, relativeTo: .caption2))
      .foregroundStyle(Palette.signalInk)
      .lineLimit(1)
      .padding(.horizontal, 6)
      .padding(.vertical, 2)
      .background(Palette.signal.opacity(0.16), in: Capsule())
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
