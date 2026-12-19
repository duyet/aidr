import AIDRKit
import WidgetKit

/// Writes the snapshot, then asks WidgetKit to read it. Debug has no app group, so the write no-ops.
@MainActor
enum WidgetSnapshotWriter {
  static func store(_ timeline: TodayTimeline, _ items: [WidgetHeadline]) {
    WidgetSnapshotFile.save(timeline, items: items)
    WidgetCenter.shared.reloadAllTimelines()
  }
}
