import AIDRKit
import WidgetKit

/// Writes the snapshot, then asks WidgetKit to read it. Debug has no app group, so the write no-ops.
@MainActor
enum WidgetSnapshotWriter {
  static func store(_ timeline: TodayTimeline, _ items: [WidgetHeadline]) {
    WidgetSnapshotFile.save(timeline, items: items)
    WidgetCenter.shared.reloadAllTimelines()
    let pictures = items
    Task {
      await cachePictures(pictures)
      WidgetCenter.shared.reloadAllTimelines()
    }
  }

  /// The widget draws these files. A download from the widget itself often never paints.
  private static func cachePictures(_ items: [WidgetHeadline]) async {
    for item in items {
      guard let raw = item.image, let url = URL(string: raw) else { continue }
      guard let loaded = await ImagePipeline.shared.load(url, maxPixel: 1280), !loaded.isBlank,
        let jpeg = loaded.image.jpegData(compressionQuality: 0.86)
      else { continue }
      WidgetPictureFile.write(item.id, jpeg: jpeg)
    }
  }
}
