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
}

struct TodayProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: .now, timeline: .news, headlines: [])
  }

  func snapshot(for configuration: TodayWidgetIntent, in context: Context) async -> TodayEntry {
    entry(configuration)
  }

  func timeline(for configuration: TodayWidgetIntent, in context: Context) async -> Timeline<TodayEntry> {
    let next = Calendar.current.date(byAdding: .minute, value: 30, to: .now) ?? .now.addingTimeInterval(1800)
    return Timeline(entries: [entry(configuration)], policy: .after(next))
  }

  private func entry(_ configuration: TodayWidgetIntent) -> TodayEntry {
    let timeline = configuration.feed.timeline
    let headlines = WidgetSnapshotFile.load()?.headlines(timeline) ?? []
    return TodayEntry(date: .now, timeline: timeline, headlines: headlines)
  }
}

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "oneni.aidr.today", intent: TodayWidgetIntent.self, provider: TodayProvider()) { entry in
      TodayWidgetView(entry: entry)
        .containerBackground(Palette.background, for: .widget)
    }
    .configurationDisplayName("AI;DR")
    .description("The latest post. Choose News, Paper of the day, or Models. Every size.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge])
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
      if let latest {
        Text(latest.title)
          .font(.headline(titleSize, .semibold, relativeTo: .headline))
          .foregroundStyle(Palette.foreground)
          .lineLimit(titleLines)
          .minimumScaleFactor(0.85)
        if let preview = latest.preview {
          Text(preview)
            .font(.inter(previewSize, .regular, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(previewLines)
        }
        if !more.isEmpty {
          VStack(alignment: .leading, spacing: Spacing.xs) {
            ForEach(more) { item in
              Text(item.title)
                .font(.headline(14, .medium, relativeTo: .subheadline))
                .foregroundStyle(Palette.foreground)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
          }
          .padding(.top, Spacing.xs)
        }
      } else {
        Text("Open AI;DR")
          .font(.inter(15, .medium, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(2)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .widgetURL(WidgetLink.url(entry.timeline))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label(latest, more))
  }

  private var header: some View {
    HStack(spacing: Spacing.sm) {
      BrandMark(size: family == .systemSmall ? 18 : 16)
      Text(feedName)
        .font(.inter(12, .medium, relativeTo: .caption))
        .foregroundStyle(Palette.mutedForeground)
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

  /// Small is the latest post only. Medium adds one more title. Large and extra large add the rest.
  private var moreLimit: Int {
    switch family {
    case .systemSmall: 0
    case .systemMedium: 1
    default: 4
    }
  }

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
