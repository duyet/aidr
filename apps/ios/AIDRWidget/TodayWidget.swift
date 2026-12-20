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
  static let description = IntentDescription("AI;DR")

  @Parameter(title: "AI;DR", default: .news)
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
    .description("AI;DR")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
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
    let shown = Array(entry.headlines.prefix(limit))
    VStack(alignment: .leading, spacing: Spacing.sm) {
      BrandMark(size: family == .systemSmall ? 22 : 18)
      if shown.isEmpty {
        Text("Open AI;DR")
          .font(.inter(15, .medium, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(2)
      } else if family == .systemSmall, let title = shown.first?.title {
        Text(title)
          .font(.headline(16, .semibold, relativeTo: .headline))
          .foregroundStyle(Palette.foreground)
          .lineLimit(4)
          .minimumScaleFactor(0.85)
      } else {
        ForEach(shown) { item in
          Text(item.title)
            .font(.headline(15, .semibold, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
            .lineLimit(family == .systemLarge ? 1 : 2)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .widgetURL(WidgetLink.url(entry.timeline))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(shown.isEmpty ? "Open AI;DR" : shown.map(\.title).joined(separator: ", "))
  }

  private var limit: Int {
    switch family {
    case .systemSmall: 1
    case .systemMedium: 3
    default: 6
    }
  }
}
