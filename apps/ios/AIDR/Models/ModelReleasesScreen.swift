import AIDRKit
import SwiftUI
import UIKit

struct ModelReleasesScreen: View {
  /// Picks the saved page the timeline loads. Nothing the reader sees on this screen follows it:
  /// the listing is English in Vietnamese too (owner, 2026-12-14: "do not translate on model listing page").
  let lang: Lang
  let asTimeline: Bool
  private let en = Lang.en
  @State private var timeline: ModelTimeline
  @AppStorage(SettingsKey.modelsFilter) private var storedFilter = ""
  @State private var choosing = false
  @State private var contributing = false
  @Environment(\.scenePhase) private var scenePhase
  @Environment(ReaderPrefsStore.self) private var prefsStore

  init(lang: Lang, asTimeline: Bool = false) {
    self.lang = lang
    self.asTimeline = asTimeline
    _timeline = State(initialValue: ModelTimeline.shared(lang))
  }

  private var filter: ModelFilter { ModelFilter(stored: storedFilter) }

  private var widgetToken: String {
    guard let page = timeline.page else { return "none" }
    let minute = timeline.first.savedAt.map { Int($0.timeIntervalSince1970 / 60) } ?? 0
    let rows = WidgetHeadlines.models(page).map {
      "\($0.id)\t\($0.title)\t\($0.image ?? "")\t\($0.score ?? 0)"
    }
    return (["\(lang.rawValue)\t\(minute)"] + rows).joined(separator: "\n")
  }

  private var filterBinding: Binding<ModelFilter> {
    Binding(get: { ModelFilter(stored: storedFilter) }, set: { storedFilter = $0.stored })
  }

  var body: some View {
    content
      .background(Palette.background)
      .navigationTitle("")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) { filterButton }
        ToolbarItem(placement: .topBarTrailing) { contributeButton }
      }
      .sheet(isPresented: $contributing) { ContributeSheet(lang: lang) }
      .sheet(isPresented: $choosing) {
        ModelFilterSheet(filter: filterBinding, facets: timeline.facets, lang: lang)
          .preferredColorScheme(prefsStore.prefs.appearance.colorScheme)
          .dynamicTypeSize(prefsStore.prefs.textSize.dynamicTypeRange)
      }
      .onChange(of: storedFilter, initial: true) { timeline.select(filter) }
      .task(id: timeline.filter) { await timeline.load() }
      .onChange(of: widgetToken, initial: true) { _, token in
        guard token != "none", let page = timeline.page else { return }
        WidgetSnapshotWriter.store(
          .models, WidgetHeadlines.models(page), edition: WidgetEdition(lang: lang, updatedAt: timeline.first.savedAt))
      }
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
            OfflineBanner(savedAt: timeline.first.savedAt, lang: en, identifier: "models-offline-note")
              .padding(.bottom, Spacing.md)
          }
          if !filter.isDefault { activeFilters }
          if page.releases.isEmpty { empty }
          ForEach(page.byMonth) { month in
            Text(month.title(en))
              .font(.headline(19, .semibold, relativeTo: .title3))
              .foregroundStyle(Palette.foreground)
              .accessibilityAddTraits(.isHeader)
              .accessibilityIdentifier("models-month-\(month.id)")
              .padding(.top, Spacing.xl)
            ForEach(month.days) { day in
              Text(TodayFormat.dayTitle(day.date, lang: en) ?? day.date)
                .font(.inter(13, .semibold, relativeTo: .footnote))
                .foregroundStyle(Palette.mutedForeground)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, Spacing.md)
                .padding(.bottom, Spacing.xs)
              ForEach(day.releases) { release in
                ModelTimelineRow(
                  release: release, lang: en, showsFlagship: filter.tier != .flagship,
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
        .aidrReadingColumn()
      }
      .refreshable { await timeline.load(force: true) }
    } else {
      if timeline.first.refreshFailed {
        LoadFailedView(lang: en, isRetrying: timeline.first.isRefreshing) { await timeline.load(force: true) }
      } else {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
  }

  /// A plus at the trailing edge. Suggests a link, the same sheet as the rest of the app.
  private var contributeButton: some View {
    Button { contributing = true } label: {
      Image(systemName: "plus")
        .font(.system(size: 16, weight: .semibold))
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang.pick("Gợi ý tin", "Suggest a story"))
    .accessibilityIdentifier("models-contribute")
  }

  /// The sliders button: opens the Models filter (not the news Customize sheet) and wears the number of filters set.
  private var filterButton: some View {
    ModelFilterButton(count: filter.activeCount, lang: en) { choosing = true }
  }

  private var activeFilters: some View {
    let count = filter.activeCount
    return HStack(spacing: Spacing.sm) {
      Text("\(count) \(count == 1 ? "filter" : "filters") on")
        .font(.inter(13, .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
      Button { storedFilter = ModelFilter.unfiltered.stored } label: {
        Text("Reset")
          .font(.inter(13, .semibold, relativeTo: .footnote))
          .foregroundStyle(Palette.accent)
          .frame(minWidth: 44, minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("models-filter-clear")
    }
    .padding(.top, Spacing.xs)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("models-filter-summary")
  }

  @ViewBuilder private var empty: some View {
    if filter.isDefault {
      ContentUnavailableView {
        Label("No new models yet", systemImage: "cube.transparent")
      } description: {
        Text("New models show here as the listings name them.")
      }
      .padding(.top, Spacing.xxl)
      .accessibilityIdentifier("models-empty")
    } else {
      ContentUnavailableView {
        Label(
          "No releases match these filters.",
          systemImage: "line.3.horizontal.decrease.circle")
      } actions: {
        Button("Reset") { storedFilter = ModelFilter.unfiltered.stored }
          .accessibilityIdentifier("models-empty-reset")
      }
      .padding(.top, Spacing.xxl)
      .accessibilityIdentifier("models-empty")
    }
  }

  private var showMore: some View {
    VStack(spacing: Spacing.sm) {
      if timeline.moreFailed {
        Text("Couldn't load more. Try again.")
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("models-more-error")
      }
      Button { Task { await timeline.loadMore() } } label: {
        HStack(spacing: Spacing.sm) {
          if timeline.isLoadingMore { ProgressView() }
          Text("Show more")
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
    let text = Text(credit.line(en))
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
        VStack(alignment: .leading, spacing: 2) {
          Text(release.family)
            .font(.inter(16, release.flagship ? .bold : .semibold, relativeTo: .body))
            .foregroundStyle(Palette.foreground)
            .lineLimit(1)
            .multilineTextAlignment(.leading)
          if let summary = release.summary {
            Text(summary)
              .font(.inter(12.5, relativeTo: .caption))
              .foregroundStyle(Palette.mutedForeground)
              .lineLimit(1)
          }
          Text(release.byline(lang))
            .font(.inter(12.5, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(1)
          FlowLayout(spacing: Spacing.xs, lineSpacing: Spacing.xs) {
            if badged { FlagshipBadge() }
            if let reasoning = release.reasoning {
              Text(reasoning.label)
                .font(.inter(10.5, .semibold, relativeTo: .caption2))
                .foregroundStyle(Palette.foreground)
                .lineLimit(1)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Palette.foreground.opacity(0.08), in: Capsule())
            }
            if let taskKind = release.taskKind { ModelTaskBadge(kind: taskKind) }
            ModelKindBadge(kind: release.kind)
          }
        }
        .padding(.vertical, Spacing.sm)
        Spacer(minLength: Spacing.sm)
        if let shot = release.shots.first {
          ModelRowThumb(url: shot.imageURL)
        }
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
      ([release.family, release.summary, release.byline(lang), release.reasoning?.label, release.taskKind?.label, release.kind.label]
        + (badged ? [ModelFilter.flagshipLabel] : []))
        .compactMap { $0 }
        .joined(separator: ", "))
    .accessibilityIdentifier("model-release-\(release.id)")
  }

  private var badged: Bool { release.flagship && showsFlagship }

  /// The announcement picture, the size of a news thumbnail. Hidden when the file does not load.
  private struct ModelRowThumb: View {
    let url: URL
    @State private var picture: PipelineImage?
    @State private var failed = false

    var body: some View {
      if failed {
        EmptyView()
      } else {
        let shape = RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
        Group {
          if let picture, !picture.isBlank {
            Image(uiImage: picture.image).resizable().scaledToFill()
          } else {
            Palette.muted
          }
        }
        .frame(width: 56, height: 56)
        .clipShape(shape)
        .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
        .accessibilityHidden(true)
        .task(id: url) { await load() }
      }
    }

    private func load() async {
      let pipeline = ImagePipeline.shared
      if let hit = pipeline.cached(url, maxPixel: ImagePipeline.row), !hit.isBlank {
        picture = hit
        return
      }
      let loaded = await pipeline.load(url, maxPixel: ImagePipeline.row)
      if Task.isCancelled { return }
      if let loaded, !loaded.isBlank {
        picture = loaded
      } else {
        failed = true
      }
    }
  }

  /// Flagship stays on the signal colour. Every other lab uses its chart colour, the same one on every chart.
  private var dot: Color {
    if release.flagship { return Palette.signal }
    if let light = release.accentLight, let dark = release.accentDark,
      light.hasPrefix("#"), dark.hasPrefix("#")
    {
      return Color(light: light, dark: dark)
    }
    return Palette.mutedForeground
  }

  private var rail: some View {
    ZStack {
      VStack(spacing: 0) {
        Rectangle().fill(isFirst ? Color.clear : Palette.border)
        Rectangle().fill(isLast ? Color.clear : Palette.border)
      }
      .frame(width: 1.5)
      Circle().fill(dot).frame(width: 7, height: 7)
    }
    .frame(width: 12)
    .frame(maxHeight: .infinity)
    .accessibilityHidden(true)
  }
}

/// "Flagship", small, on the signal wash.
private struct FlagshipBadge: View {
  var body: some View {
    Text(ModelFilter.flagshipLabel)
      .font(.inter(10.5, .semibold, relativeTo: .caption2))
      .foregroundStyle(Palette.signalWashInk)
      .lineLimit(1)
      .padding(.horizontal, 6)
      .padding(.vertical, 2)
      .background(Palette.signal.opacity(0.16), in: Capsule())
      .accessibilityHidden(true)
  }
}

/// "LLM", "TTS", "Decision", or another closed modality. Not Open Weight vs API.
struct ModelTaskBadge: View {
  let kind: ModelTaskKind

  var body: some View {
    Text(kind.label)
      .font(.inter(11, .semibold, relativeTo: .caption2))
      .foregroundStyle(Palette.foreground)
      .lineLimit(1)
      .padding(.horizontal, Spacing.sm)
      .padding(.vertical, 3)
      .background(Palette.foreground.opacity(0.08), in: Capsule())
      .accessibilityIdentifier("model-task-\(kind.rawValue)")
  }
}

/// "Open Weight" or "API", small.
struct ModelKindBadge: View {
  let kind: ModelKind

  var body: some View {
    Text(kind.label)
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
      logo = hit.isBlank ? nil : hit.image
      return
    }
    let loaded = await pipeline.load(logoURL, maxPixel: ImagePipeline.logo)
    if Task.isCancelled { return }
    // A blank file is not a logo. Keep the monogram rather than a white tile.
    withAnimation(Motion.fade) { logo = loaded?.isBlank == false ? loaded?.image : nil }
  }
}
