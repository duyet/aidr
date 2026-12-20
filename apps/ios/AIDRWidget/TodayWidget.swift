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
}

struct TodayWidgetIntent: WidgetConfigurationIntent {
  // `let` satisfies the protocol and stays concurrency-safe. A stored `var` is shared mutable state.
  static let title: LocalizedStringResource = "AI;DR"
  static let description = IntentDescription("The latest post. Choose News, Paper of the day, or Models.")

  @Parameter(title: "Show", default: .news)
  var feed: TodayWidgetFeed
}

struct TodayEntry: TimelineEntry {
  let date: Date
  let timeline: TodayTimeline
  let headlines: [WidgetHeadline]
  /// Pictures already decoded, keyed by headline id. Missing when the post has none or it did not load.
  let images: [String: UIImage]
}

struct TodayProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: .now, timeline: .news, headlines: [], images: [:])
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
    let headlines = WidgetSnapshotFile.load()?.headlines(timeline) ?? []
    let images = await WidgetPictures.load(headlines)
    return TodayEntry(date: .now, timeline: timeline, headlines: headlines, images: images)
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

  /// Eight seconds, then the widget draws without that picture. A hung download must not block the timeline.
  private static func one(_ id: String, _ url: URL) async -> (String, UIImage)? {
    await withTaskGroup(of: UIImage?.self) { group in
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
    .description("The latest post, on its picture. Choose News, Paper of the day, or Models.")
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
    let latest = entry.headlines.first
    let more = Array(entry.headlines.dropFirst().prefix(moreLimit))
    VStack(alignment: .leading, spacing: Spacing.sm) {
      header
      Spacer(minLength: 0)
      if let latest {
        Text(latest.title)
          .font(.headline(titleSize, .semibold, relativeTo: .headline))
          .foregroundStyle(ink)
          .lineLimit(titleLines)
          .minimumScaleFactor(0.85)
        if showsPreview, let preview = latest.preview {
          Text(preview)
            .font(.inter(previewSize, .regular, relativeTo: .caption))
            .foregroundStyle(mute)
            .lineLimit(previewLines)
        }
        if !more.isEmpty {
          VStack(alignment: .leading, spacing: Spacing.xs) {
            ForEach(more) { item in
              HStack(spacing: Spacing.sm) {
                thumb(item)
                Text(item.title)
                  .font(.headline(14, .medium, relativeTo: .subheadline))
                  .foregroundStyle(ink)
                  .lineLimit(1)
              }
            }
          }
          .padding(.top, Spacing.xs)
        }
      } else {
        Text("Open AI;DR")
          .font(.inter(15, .medium, relativeTo: .body))
          .foregroundStyle(mute)
          .lineLimit(2)
      }
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .containerBackground(for: .widget) { backdrop }
    .widgetURL(WidgetLink.url(entry.timeline))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label(latest, more))
  }

  private var hero: UIImage? {
    entry.headlines.first.flatMap { entry.images[$0.id] }
  }

  /// White type on the photograph. The plain background keeps the app's own colors.
  private var onPhoto: Bool { hero != nil }
  private var ink: Color { onPhoto ? .white : Palette.foreground }
  private var mute: Color { onPhoto ? .white.opacity(0.86) : Palette.mutedForeground }

  @ViewBuilder private var backdrop: some View {
    if let hero {
      Image(uiImage: hero)
        .resizable()
        .scaledToFill()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipped()
        .overlay {
          LinearGradient(
            colors: [.black.opacity(0.15), .black.opacity(0.05), .black.opacity(0.78)],
            startPoint: .top, endPoint: .bottom)
        }
    } else {
      Palette.background
    }
  }

  @ViewBuilder private func thumb(_ item: WidgetHeadline) -> some View {
    let shape = RoundedRectangle(cornerRadius: 4, style: .continuous)
    if let image = entry.images[item.id] {
      Image(uiImage: image)
        .resizable()
        .scaledToFill()
        .frame(width: 28, height: 28)
        .clipShape(shape)
    } else {
      shape.fill(onPhoto ? Color.white.opacity(0.2) : Palette.muted)
        .frame(width: 28, height: 28)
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

  /// Small is the latest title on its picture. Medium adds the summary. Large and extra large add more posts.
  private var moreLimit: Int {
    switch family {
    case .systemSmall, .systemMedium: 0
    case .systemLarge: 3
    default: 4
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

  private func label(_ latest: WidgetHeadline?, _ more: [WidgetHeadline]) -> String {
    guard let latest else { return "Open AI;DR" }
    let titles = [latest.title] + more.map(\.title)
    if let preview = latest.preview {
      return (titles + [preview]).joined(separator: ", ")
    }
    return titles.joined(separator: ", ")
  }
}
