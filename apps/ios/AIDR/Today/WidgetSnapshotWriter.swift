import AIDRKit
import WidgetKit

/// Writes the snapshot, then asks WidgetKit to read it. Debug has no app group, so the write no-ops.
@MainActor
enum WidgetSnapshotWriter {
  /// The pictures already saved for each timeline, so a new time or count does not encode them again.
  private static var saved: [TodayTimeline: [String]] = [:]

  static func store(_ timeline: TodayTimeline, _ items: [WidgetHeadline], edition: WidgetEdition) {
    WidgetSnapshotFile.save(timeline, items: items, edition: edition)
    WidgetCenter.shared.reloadAllTimelines()
    let pictures = WidgetPicturePlan.requests(items, layout: .all, rows: items.count)
      + WidgetPicturePlan.requests(items, layout: .logos, rows: items.count)
    let urls = pictures.map(\.url)
    guard saved[timeline] != urls else { return }
    saved[timeline] = urls
    Task {
      await cachePictures(pictures)
      WidgetCenter.shared.reloadAllTimelines()
    }
  }

  /// The widget draws these files. A download from the widget itself often never paints.
  private static func cachePictures(_ pictures: [WidgetPicturePlan.Request]) async {
    for picture in pictures {
      guard let url = URL(string: picture.url) else { continue }
      guard let loaded = await ImagePipeline.shared.load(url, maxPixel: picture.maxPixel), !loaded.isBlank,
        let jpeg = loaded.image.jpegData(compressionQuality: 0.86)
      else { continue }
      WidgetPictureFile.write(picture.key, jpeg: jpeg)
    }
  }
}
