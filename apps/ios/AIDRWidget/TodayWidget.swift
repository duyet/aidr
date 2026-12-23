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

/// The raw values stay as they are: a widget someone already placed has one saved.
enum WidgetStyle: String, AppEnum {
  case photo, list, grid, stack

  var layout: WidgetCardLayout {
    switch self {
    case .photo: .lead
    case .list: .brief
    case .grid: .grid
    case .stack: .stack
    }
  }

  /// These show one story and an arrow to the next. The others always start from the first story.
  var steps: Bool { self == .photo || self == .stack }

  static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: "Layout")
  }

  static var caseDisplayRepresentations: [WidgetStyle: DisplayRepresentation] {
    [
      .list: "Brief",
      .photo: "Lead story",
      .grid: "Grid",
      .stack: "Stack",
    ]
  }
}

enum WidgetTint: String, AppEnum {
  case paper, yellow

  var color: WidgetCardColor { self == .yellow ? .yellow : .paper }

  static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: "Color")
  }

  static var caseDisplayRepresentations: [WidgetTint: DisplayRepresentation] {
    [
      .paper: "White, or dark with the phone",
      .yellow: "Yellow",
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
  static let description = IntentDescription("Today's stories. Choose News, Paper of the day, or Models.")

  @Parameter(title: "Show", default: .news)
  var feed: TodayWidgetFeed

  @Parameter(title: "Layout", default: .list)
  var layout: WidgetStyle

  @Parameter(title: "Color", default: .paper)
  var color: WidgetTint

  @Parameter(title: "Pictures", default: true)
  var pictures: Bool

  /// The most stories to show. A size shows fewer when their headlines need the room.
  @Parameter(title: "Stories", default: .six)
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
  let content: WidgetCardContent
  /// Pictures already decoded, by `WidgetPicturePlan.Request.key`. Missing when there is none or it did not load.
  let images: [String: UIImage]
  let style: WidgetStyle
  let color: WidgetTint
  let pictures: Bool
}

struct TodayProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(
      date: .now, content: WidgetCardContent(timeline: .news, headlines: [], edition: WidgetEdition(lang: .preferred())),
      images: [:], style: .list, color: .paper, pictures: true)
  }

  func snapshot(for configuration: TodayWidgetIntent, in context: Context) async -> TodayEntry {
    await entry(configuration, family: context.family)
  }

  func timeline(for configuration: TodayWidgetIntent, in context: Context) async -> Timeline<TodayEntry> {
    let now = Date.now
    let half = Calendar.current.date(byAdding: .minute, value: 30, to: now) ?? now.addingTimeInterval(1800)
    // "Updated 23:11" turns into "Saved yesterday" at midnight, not half an hour later.
    let midnight = Calendar.current.startOfDay(for: now.addingTimeInterval(86_400))
    return Timeline(
      entries: [await entry(configuration, family: context.family)], policy: .after(min(half, midnight)))
  }

  private func entry(_ configuration: TodayWidgetIntent, family: WidgetFamily) async -> TodayEntry {
    let timeline = configuration.feed.timeline
    let style = configuration.layout
    let saved = WidgetSnapshotFile.load()
    let all = saved?.headlines(timeline) ?? []
    let index = style.steps && !family.isAccessory ? WidgetPageFile.index(timeline) : 0
    // The stack and the larger lead draw the stories after the first one too.
    let count = style.steps ? all.count : configuration.stories.count
    let headlines = WidgetWindow.slice(all, index: index, count: count)
    let content = WidgetCardContent(
      timeline: timeline, headlines: headlines, edition: saved?.edition(timeline) ?? WidgetEdition(lang: .preferred()),
      position: all.isEmpty ? 0 : index % all.count, total: all.count)
    var images: [String: UIImage] = [:]
    if configuration.pictures, let plan = plan(style, timeline: timeline, family: family) {
      images = await WidgetPictures.load(
        WidgetPicturePlan.requests(headlines, layout: plan, rows: family.pictureRows))
    }
    return TodayEntry(
      date: .now, content: content, images: images, style: style, color: configuration.color,
      pictures: configuration.pictures)
  }

  /// Nil when the size draws no picture, so none is decoded.
  private func plan(_ style: WidgetStyle, timeline: TodayTimeline, family: WidgetFamily) -> WidgetPicturePlan.Layout? {
    if family.isAccessory { return nil }
    return switch style {
    case .photo, .stack: .lead
    case .grid: .grid
    // The brief draws the logos of models, and one picture in the largest size.
    case .list: timeline == .models ? .logos : timeline == .news && family == .systemExtraLarge ? .lead : nil
    }
  }
}

extension WidgetFamily {
  var isAccessory: Bool {
    switch self {
    case .accessoryCircular, .accessoryRectangular, .accessoryInline: true
    default: false
    }
  }

  /// How many pictures or logos a grid or a model list draws at this size.
  var pictureRows: Int {
    switch self {
    case .systemSmall: 1
    case .systemMedium: 3
    default: 6
    }
  }

  var card: WidgetCardSize {
    switch self {
    case .systemSmall: .small
    case .systemMedium: .medium
    case .systemExtraLarge: .extraLarge
    case .accessoryCircular: .circular
    case .accessoryRectangular: .rectangular
    case .accessoryInline: .inline
    default: .large
    }
  }
}

/// Loads the pictures named in the snapshot. The edition itself stays in the app-group file.
enum WidgetPictures {
  static func load(_ requests: [WidgetPicturePlan.Request]) async -> [String: UIImage] {
    var images: [String: UIImage] = [:]
    await withTaskGroup(of: (String, UIImage)?.self) { group in
      for request in requests {
        guard let url = URL(string: request.url) else { continue }
        group.addTask { await Self.one(request.key, url, maxPixel: request.maxPixel) }
      }
      for await found in group {
        if let found { images[found.0] = found.1 }
      }
    }
    return images
  }

  /// The file the app already saved, then a short download.
  private static func one(_ id: String, _ url: URL, maxPixel: Int) async -> (String, UIImage)? {
    if let data = WidgetPictureFile.read(id), let saved = ImagePipeline.decode(data, maxPixel: maxPixel) {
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
    .description("Today's AI stories. Choose the source, layout, color, pictures, and how many stories.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge, .systemExtraLarge,
      .accessoryCircular, .accessoryRectangular, .accessoryInline,
    ])
    .contentMarginsDisabled()
  }
}

@main
struct AIDRWidgetBundle: WidgetBundle {
  var body: some Widget {
    TodayWidget()
  }
}

/// Gives `WidgetCard` what only WidgetKit knows: the size, clear or tinted icons, the links and the arrow.
struct TodayWidgetView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var renderingMode
  @Environment(\.showsWidgetContainerBackground) private var hasBackground
  let entry: TodayEntry

  private var timeline: TodayTimeline { entry.content.timeline }

  var body: some View {
    WidgetCard(
      entry.content, size: family.card, layout: entry.style.layout, color: entry.color.color, images: entry.images,
      pictures: entry.pictures, accented: renderingMode == .accented, hasBackground: hasBackground,
      open: { headline, row in
        // Small has one tap target, the `widgetURL` below.
        guard family != .systemSmall, let url = WidgetLink.url(timeline, headline: headline) else { return row }
        return AnyView(Link(destination: url) { row })
      },
      next: { label in
        AnyView(Button(intent: NextWidgetStory(feed: TodayWidgetFeed(timeline))) { label }.buttonStyle(.plain))
      }
    )
    .containerBackground(for: .widget) {
      if !family.isAccessory { WidgetCard.background(entry.color.color) }
    }
    .widgetURL(WidgetLink.url(timeline, headline: entry.content.headlines.first))
    .accessibilityElement(children: .contain)
  }
}
