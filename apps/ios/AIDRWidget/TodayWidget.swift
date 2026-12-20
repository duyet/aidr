import AIDRKit
import AppIntents
import SwiftUI
import WidgetKit

enum TodayWidgetFeed: String, AppEnum {
  case news, papers, models

  static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: "AI;DR")
  }

  static var caseDisplayRepresentations: [TodayWidgetFeed: DisplayRepresentation] {
    [
      .news: "News",
      .papers: "Paper of the day",
      .models: "Models",
    ]
  }

  var timeline: TodayTimeline {
    switch self {
    case .news: .news
    case .papers: .papers
    case .models: .models
    }
  }

  init(_ timeline: TodayTimeline) {
    switch timeline {
    case .news: self = .news
    case .papers: self = .papers
    case .models: self = .models
    }
  }
}

enum WidgetStyle: String, AppEnum {
  case photo, list, grid, stack

  static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: "Layout")
  }

  static var caseDisplayRepresentations: [WidgetStyle: DisplayRepresentation] {
    [
      .photo: "Photo",
      .list: "List",
      .grid: "Grid",
      .stack: "Stack",
    ]
  }
}

enum WidgetStoryCount: String, AppEnum {
  case one, three, six

  var count: Int {
    switch self {
    case .one: 1
    case .three: 3
    case .six: 6
    }
  }

  static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: "Stories")
  }

  static var caseDisplayRepresentations: [WidgetStoryCount: DisplayRepresentation] {
    [
      .one: "1",
      .three: "3",
      .six: "6",
    ]
  }
}

struct TodayWidgetIntent: WidgetConfigurationIntent {
  // `let` satisfies the protocol and stays concurrency-safe. A stored `var` is shared mutable state.
  static let title: LocalizedStringResource = "AI;DR"
  static let description = IntentDescription("The latest post. Choose News, Paper of the day, or Models.")

  @Parameter(title: "Show", default: .news)
  var feed: TodayWidgetFeed

  @Parameter(title: "Layout", default: .photo)
  var layout: WidgetStyle

  @Parameter(title: "Pictures", default: true)
  var pictures: Bool

  @Parameter(title: "Stories", default: .three)
  var stories: WidgetStoryCount
}

/// Moves the widget to the next story. A widget cannot scroll, so this is the stack's swipe.
struct NextWidgetStory: AppIntent {
  static let title: LocalizedStringResource = "Next story"
  static var isDiscoverable: Bool { false }

  @Parameter(title: "Show")
  var feed: TodayWidgetFeed

  init() {}

  init(feed: TodayWidgetFeed) {
    self.feed = feed
  }

  func perform() async throws -> some IntentResult {
    let count = WidgetSnapshotFile.load()?.headlines(feed.timeline).count ?? 0
    WidgetPageFile.advance(feed.timeline, count: count)
    WidgetCenter.shared.reloadTimelines(ofKind: "oneni.aidr.today")
    return .result()
  }
}

struct TodayEntry: TimelineEntry {
  let date: Date
  let timeline: TodayTimeline
  let headlines: [WidgetHeadline]
  /// Pictures already decoded, keyed by headline id. Missing when the post has none or it did not load.
  let images: [String: UIImage]
  let style: WidgetStyle
  let pictures: Bool
  let canAdvance: Bool
}

struct TodayProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(
      date: .now, timeline: .news, headlines: [], images: [:], style: .photo, pictures: true, canAdvance: false)
  }

  func snapshot(for configuration: TodayWidgetIntent, in context: Context) async -> TodayEntry {
    await entry(configuration)
  }

  func timeline(for configuration: TodayWidgetIntent, in context: Context) async -> Timeline<TodayEntry> {
    let next = Calendar.current.date(byAdding: .minute, value: 30, to: .now) ?? .now.addingTimeInterval(1800)
    return Timeline(entries: [await entry(configuration)], policy: .after(next))
  }

  private func entry(_ configuration: TodayWidgetIntent) async -> TodayEntry {
    let timeline = configuration.feed.timeline
    let all = WidgetSnapshotFile.load()?.headlines(timeline) ?? []
    let headlines = WidgetWindow.slice(all, index: WidgetPageFile.index(timeline), count: configuration.stories.count)
    let images = configuration.pictures ? await WidgetPictures.load(headlines) : [:]
    return TodayEntry(
      date: .now, timeline: timeline, headlines: headlines, images: images,
      style: configuration.layout, pictures: configuration.pictures, canAdvance: all.count > 1)
  }
}

/// Loads the pictures named in the snapshot. The edition itself stays in the app-group file.
enum WidgetPictures {
  static func load(_ headlines: [WidgetHeadline]) async -> [String: UIImage] {
    var images: [String: UIImage] = [:]
    await withTaskGroup(of: (String, UIImage)?.self) { group in
      for item in headlines {
        guard let raw = item.image, let url = URL(string: raw) else { continue }
        group.addTask { await Self.one(item.id, url) }
      }
      for await found in group {
        if let found { images[found.0] = found.1 }
      }
    }
    return images
  }

  /// The file the app already saved, then a short download. Eight seconds, then the widget draws without that picture.
  private static func one(_ id: String, _ url: URL) async -> (String, UIImage)? {
    if let data = WidgetPictureFile.read(id), let saved = ImagePipeline.decode(data, maxPixel: 480) {
      return (id, saved.image)
    }
    return await withTaskGroup(of: UIImage?.self) { group in
      group.addTask {
        guard let loaded = await ImagePipeline.shared.load(url, maxPixel: 640) else { return nil }
        return loaded.image
      }
      group.addTask {
        try? await Task.sleep(for: .seconds(8))
        return nil
      }
      let image = await group.next() ?? nil
      group.cancelAll()
      guard let image else { return nil }
      return (id, image)
    }
  }
}

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "oneni.aidr.today", intent: TodayWidgetIntent.self, provider: TodayProvider()) { entry in
      TodayWidgetView(entry: entry)
    }
    .configurationDisplayName("AI;DR")
    .description("The latest post, on its picture. Choose the source, layout, pictures, and how many stories.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge])
    .contentMarginsDisabled()
  }
}

@main
struct AIDRWidgetBundle: WidgetBundle {
  var body: some Widget {
    TodayWidget()
  }
}

struct TodayWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: TodayEntry

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      header
      content
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .containerBackground(for: .widget) { backdrop }
    .widgetURL(WidgetLink.url(entry.timeline))
    .accessibilityElement(children: .contain)
  }

  @ViewBuilder private var content: some View {
    if entry.headlines.isEmpty {
      Spacer(minLength: 0)
      Text("Open AI;DR")
        .font(.inter(15, .medium, relativeTo: .body))
        .foregroundStyle(mute)
        .lineLimit(2)
    } else if entry.style == .list {
      list
    } else if entry.style == .grid {
      grid
    } else {
      photo
    }
  }

  private var photo: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Spacer(minLength: 0)
      if let latest = entry.headlines.first {
        Text(latest.title)
          .font(.headline(titleSize, .semibold, relativeTo: .headline))
          .foregroundStyle(ink)
          .lineLimit(titleLines)
          .minimumScaleFactor(0.85)
        if showsPreview, let preview = latest.preview, entry.style == .photo {
          Text(preview)
            .font(.inter(previewSize, .regular, relativeTo: .caption))
            .foregroundStyle(mute)
            .lineLimit(previewLines)
        }
      }
      if entry.style == .stack, let next = entry.headlines.dropFirst().first {
        nextCard(next)
      } else if entry.canAdvance {
        nextButton
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }

  private var list: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      ForEach(listed) { item in
        HStack(spacing: Spacing.sm) {
          if entry.pictures { thumb(item) }
          Text(item.title)
            .font(.headline(14, .medium, relativeTo: .subheadline))
            .foregroundStyle(ink)
            .lineLimit(family == .systemSmall ? 2 : 1)
        }
      }
      Spacer(minLength: 0)
      if entry.canAdvance { nextButton }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }

  private var grid: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      ForEach(Array(gridRows.enumerated()), id: \.offset) { _, row in
        HStack(alignment: .top, spacing: Spacing.sm) {
          gridCell(row.0)
          if let second = row.1 {
            gridCell(second)
          } else {
            Spacer(minLength: 0)
          }
        }
      }
      Spacer(minLength: 0)
      if entry.canAdvance { nextButton }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }

  private var hero: UIImage? {
    entry.headlines.first.flatMap { entry.images[$0.id] }
  }

  /// White type on the photograph. List and grid keep the app's own colors.
  private var onPhoto: Bool { hero != nil && (entry.style == .photo || entry.style == .stack) }
  private var ink: Color { onPhoto ? .white : Palette.foreground }
  private var mute: Color { onPhoto ? .white.opacity(0.86) : Palette.mutedForeground }

  /// An unbounded frame here collapses, so the photo never paints and the panel stays the system black.
  /// The stack takes the size WidgetKit proposes, and the picture fills that.
  @ViewBuilder private var backdrop: some View {
    ZStack {
      Palette.background
      if let hero, onPhoto {
        Image(uiImage: hero)
          .resizable()
          .scaledToFill()
        LinearGradient(
          colors: [.black.opacity(0.2), .black.opacity(0.05), .black.opacity(0.78)],
          startPoint: .top, endPoint: .bottom)
      }
    }
  }

  private var nextButton: some View {
    Button(intent: NextWidgetStory(feed: TodayWidgetFeed(entry.timeline))) {
      HStack(spacing: Spacing.xs) {
        Text("Next")
          .font(.inter(12, .medium, relativeTo: .caption))
        Image(systemName: "chevron.up")
          .font(.system(size: 11, weight: .semibold))
      }
      .foregroundStyle(ink)
      .padding(.horizontal, Spacing.sm)
      .padding(.vertical, 4)
      .background(onPhoto ? Color.white.opacity(0.18) : Palette.muted, in: Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Next story")
  }

  private func nextCard(_ item: WidgetHeadline) -> some View {
    Button(intent: NextWidgetStory(feed: TodayWidgetFeed(entry.timeline))) {
      HStack(spacing: Spacing.sm) {
        if entry.pictures { thumb(item) }
        Text(item.title)
          .font(.headline(13, .medium, relativeTo: .caption))
          .foregroundStyle(ink)
          .lineLimit(1)
        Spacer(minLength: 0)
        Image(systemName: "chevron.up")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(ink)
      }
      .padding(Spacing.sm)
      .background(onPhoto ? Color.black.opacity(0.35) : Palette.muted, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Next story")
  }

  private func gridCell(_ item: WidgetHeadline) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      if entry.pictures { thumb(item, side: family == .systemSmall ? 36 : 44) }
      Text(item.title)
        .font(.headline(12, .medium, relativeTo: .caption))
        .foregroundStyle(ink)
        .lineLimit(2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private var listed: [WidgetHeadline] {
    let cap = family == .systemSmall ? 2 : (family == .systemMedium ? 3 : 6)
    return Array(entry.headlines.prefix(cap))
  }

  private var gridRows: [(WidgetHeadline, WidgetHeadline?)] {
    let items = listed
    var rows: [(WidgetHeadline, WidgetHeadline?)] = []
    var index = 0
    while index < items.count {
      let next = index + 1 < items.count ? items[index + 1] : nil
      rows.append((items[index], next))
      index += 2
    }
    return rows
  }

  @ViewBuilder private func thumb(_ item: WidgetHeadline, side: CGFloat = 28) -> some View {
    let shape = RoundedRectangle(cornerRadius: 4, style: .continuous)
    if let image = entry.images[item.id] {
      Image(uiImage: image)
        .resizable()
        .scaledToFill()
        .frame(width: side, height: side)
        .clipShape(shape)
    } else {
      shape.fill(onPhoto ? Color.white.opacity(0.2) : Palette.muted)
        .frame(width: side, height: side)
    }
  }

  private var header: some View {
    HStack(spacing: Spacing.sm) {
      BrandMark(size: family == .systemSmall ? 18 : 16)
      Text(feedName)
        .font(.inter(12, .medium, relativeTo: .caption))
        .foregroundStyle(mute)
        .lineLimit(1)
    }
  }

  private var feedName: String {
    switch entry.timeline {
    case .news: "News"
    case .papers: "Paper of the day"
    case .models: "Models"
    }
  }

  private var showsPreview: Bool { family != .systemSmall }

  private var titleSize: CGFloat { family == .systemSmall ? 15 : 17 }

  private var titleLines: Int { family == .systemSmall ? 3 : 2 }

  private var previewSize: CGFloat { family == .systemSmall ? 12 : 13 }

  private var previewLines: Int {
    switch family {
    case .systemSmall: 3
    case .systemMedium: 3
    default: 4
    }
  }

}
