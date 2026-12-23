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

  var pictureLayout: WidgetPicturePlan.Layout {
    switch self {
    case .photo: .photo
    case .stack: .stack
    case .list, .grid: .rows
    }
  }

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
    await entry(configuration, family: context.family)
  }

  func timeline(for configuration: TodayWidgetIntent, in context: Context) async -> Timeline<TodayEntry> {
    let next = Calendar.current.date(byAdding: .minute, value: 30, to: .now) ?? .now.addingTimeInterval(1800)
    return Timeline(entries: [await entry(configuration, family: context.family)], policy: .after(next))
  }

  private func entry(_ configuration: TodayWidgetIntent, family: WidgetFamily) async -> TodayEntry {
    let timeline = configuration.feed.timeline
    let all = WidgetSnapshotFile.load()?.headlines(timeline) ?? []
    let headlines = WidgetWindow.slice(all, index: WidgetPageFile.index(timeline), count: configuration.stories.count)
    let requests = WidgetPicturePlan.requests(
      headlines, layout: configuration.layout.pictureLayout, rows: family.storyRows)
    let images = configuration.pictures ? await WidgetPictures.load(requests) : [:]
    return TodayEntry(
      date: .now, timeline: timeline, headlines: headlines, images: images,
      style: configuration.layout, pictures: configuration.pictures, canAdvance: all.count > 1)
  }
}

extension WidgetFamily {
  /// How many stories a list or grid draws at this size.
  var storyRows: Int {
    switch self {
    case .systemSmall: 2
    case .systemMedium: 3
    default: 6
    }
  }
}

/// Loads the pictures named in the snapshot. The edition itself stays in the app-group file.
enum WidgetPictures {
  static func load(_ requests: [WidgetPicturePlan.Request]) async -> [String: UIImage] {
    var images: [String: UIImage] = [:]
    await withTaskGroup(of: (String, UIImage)?.self) { group in
      for request in requests {
        guard let raw = request.headline.image, let url = URL(string: raw) else { continue }
        group.addTask { await Self.one(request.headline.id, url, maxPixel: request.maxPixel) }
      }
      for await found in group {
        if let found { images[found.0] = found.1 }
      }
    }
    return images
  }

  /// The file the app already saved, then a short download. A 480px file is too soft for the plate, so it is replaced.
  private static func one(_ id: String, _ url: URL, maxPixel: Int) async -> (String, UIImage)? {
    if let data = WidgetPictureFile.read(id), let saved = ImagePipeline.decode(data, maxPixel: maxPixel),
      max(saved.image.size.width, saved.image.size.height) >= CGFloat(min(maxPixel, 900))
    {
      return (id, saved.image)
    }
    return await withTaskGroup(of: UIImage?.self) { group in
      group.addTask {
        guard let loaded = await ImagePipeline.shared.load(url, maxPixel: maxPixel) else { return nil }
        return loaded.image
      }
      group.addTask {
        try? await Task.sleep(for: .seconds(8))
        return nil
      }
      let image = await group.next() ?? nil
      group.cancelAll()
      guard let image else { return nil }
      if let jpeg = image.jpegData(compressionQuality: 0.86) {
        WidgetPictureFile.write(id, jpeg: jpeg)
      }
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
    GeometryReader { proxy in
      VStack(alignment: .leading, spacing: Spacing.sm) {
        header
        content
      }
      .padding(Spacing.md)
      .padding(.trailing, textGutter(proxy.size.width))
      .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
    }
    .containerBackground(for: .widget) { backdrop }
    .widgetURL(WidgetLink.url(entry.timeline))
    .accessibilityElement(children: .contain)
  }

  /// Leaves the right side for the sharp picture. Small has no room for a second plate.
  private func textGutter(_ width: CGFloat) -> CGFloat {
    guard onPhoto, family != .systemSmall else { return 0 }
    return width * 0.40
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
          .minimumScaleFactor(0.9)
          .shadow(color: onPhoto ? .black.opacity(0.45) : .clear, radius: 3, y: 1)
        if showsPreview, let preview = latest.preview, entry.style == .photo {
          Text(preview)
            .font(.inter(previewSize, .regular, relativeTo: .caption))
            .foregroundStyle(mute)
            .lineLimit(previewLines)
            .shadow(color: onPhoto ? .black.opacity(0.4) : .clear, radius: 2, y: 1)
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
  private var mute: Color { onPhoto ? .white.opacity(0.92) : Palette.mutedForeground }

  /// The type sits on a blur. The sharp picture keeps its own aspect on the right, instead of a soft center crop.
  @ViewBuilder private var backdrop: some View {
    ZStack {
      Palette.background
      if let hero, onPhoto {
        photoPlate(hero)
      }
    }
  }

  private func photoPlate(_ hero: UIImage) -> some View {
    GeometryReader { proxy in
      let size = proxy.size
      ZStack(alignment: .trailing) {
        Image(uiImage: hero)
          .resizable()
          .scaledToFill()
          .frame(width: size.width, height: size.height)
          .blur(radius: family == .systemSmall ? 16 : 26)
          .clipped()
        if family == .systemSmall {
          Image(uiImage: hero)
            .resizable()
            .scaledToFill()
            .frame(width: size.width, height: size.height, alignment: .trailing)
            .mask(sharpMask)
            .clipped()
        } else {
          Image(uiImage: hero)
            .resizable()
            .scaledToFit()
            .frame(width: size.width * 0.42, height: size.height - 20)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .shadow(color: .black.opacity(0.28), radius: 14, y: 5)
            .padding(.trailing, 10)
        }
        LinearGradient(stops: scrim, startPoint: .leading, endPoint: .trailing)
          .frame(width: size.width, height: size.height)
        if family == .systemSmall {
          LinearGradient(colors: [.clear, .black.opacity(0.55)], startPoint: .center, endPoint: .bottom)
            .frame(width: size.width, height: size.height)
        }
      }
      .frame(width: size.width, height: size.height)
      .clipped()
    }
  }

  private var sharpMask: LinearGradient {
    LinearGradient(
      stops: [
        .init(color: .clear, location: 0.08),
        .init(color: .black.opacity(0.35), location: 0.42),
        .init(color: .black, location: 0.72),
      ],
      startPoint: .leading, endPoint: .trailing)
  }

  private var scrim: [Gradient.Stop] {
    if family == .systemSmall {
      return [
        .init(color: .black.opacity(0.78), location: 0),
        .init(color: .black.opacity(0.55), location: 0.42),
        .init(color: .black.opacity(0.12), location: 0.78),
      ]
    }
    return [
      .init(color: .black.opacity(0.62), location: 0),
      .init(color: .black.opacity(0.38), location: 0.32),
      .init(color: .clear, location: 0.58),
    ]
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
    Array(entry.headlines.prefix(family.storyRows))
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

  private var titleSize: CGFloat {
    switch family {
    case .systemSmall: 16
    case .systemMedium: 18
    default: 20
    }
  }

  private var titleLines: Int { family == .systemSmall ? 3 : 2 }

  private var previewSize: CGFloat { family == .systemSmall ? 12 : 13 }

  private var previewLines: Int {
    switch family {
    case .systemSmall: 2
    case .systemMedium: 2
    default: 3
    }
  }

}
