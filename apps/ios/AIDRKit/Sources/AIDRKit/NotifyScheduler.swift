import Foundation
import ImageIO
import UniformTypeIdentifiers
import UserNotifications
import os

public enum NotifyAuthorization: Sendable, Equatable {
  case notDetermined, denied, authorized

  /// The Settings switch stays on only while the system allows notifications.
  /// A prompt never answered (or answered, then reset) is off, like a denied one.
  public func keepsSwitchOn(_ isOn: Bool) -> Bool { isOn && self == .authorized }
}

/// The slice of UNUserNotificationCenter the scheduler uses, so a unit test can
/// record what would be pending.
@MainActor
public protocol NotificationCentering: AnyObject {
  func authorization() async -> NotifyAuthorization
  func requestAuthorization() async -> Bool
  func add(_ request: UNNotificationRequest) async throws
  func removePending(_ identifiers: [String])
}

@MainActor
public final class SystemNotificationCenter: NotificationCentering {
  private let center = UNUserNotificationCenter.current()

  public init() {}

  public func authorization() async -> NotifyAuthorization {
    await withCheckedContinuation { continuation in
      center.getNotificationSettings { settings in
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral: continuation.resume(returning: .authorized)
        case .denied: continuation.resume(returning: .denied)
        default: continuation.resume(returning: .notDetermined)
        }
      }
    }
  }

  public func requestAuthorization() async -> Bool {
    await withCheckedContinuation { continuation in
      center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
        continuation.resume(returning: granted)
      }
    }
  }

  public func add(_ request: UNNotificationRequest) async throws {
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      center.add(request) { error in
        if let error { continuation.resume(throwing: error) } else { continuation.resume() }
      }
    }
  }

  public func removePending(_ identifiers: [String]) {
    center.removePendingNotificationRequests(withIdentifiers: identifiers)
  }
}

public enum NotifyError: Error, Equatable {
  case undecodableImage
}

/// Schedules the daily edition notification and posts the immediate banners.
///
/// One request carries the latest edition (headline, "+ N tin nữa", thumbnail)
/// for the next time the reader chose. Three more, one per following day, say
/// only that the edition is ready, so a reader who stops opening the app and
/// whose background refresh never runs still gets a daily nudge without a stale
/// headline. Every refresh replaces all four under fixed identifiers.
/// After a fetch, three kinds of banner may post at once, each under its own
/// switch and thread: the edition when it is new (`noteEditionReady`), a story
/// the Telegram channel posted as trending (`noteTrending`), and last week's
/// edition (`noteWeekly`). Rescheduling from the cache posts none. There is no
/// banner for every new ranked story: trending is the signal, so the reader is
/// not told about each of the day's dozens of stories.
@MainActor
public final class NotifyScheduler {
  public static let shared = NotifyScheduler()

  public static let dailyIDs = ["aidr.daily", "aidr.daily.1", "aidr.daily.2", "aidr.daily.3"]
  public static let testID = "aidr.test"
  /// What the pending daily requests say, so a refresh with nothing new
  /// downloads no picture and replaces nothing.
  static let dailySignatureKey = "aidr.notify.daily.signature"
  /// Immediate banners: the prefix plus the edition date, the story id or the week.
  public static let editionReadyPrefix = "aidr.notify.edition."
  public static let trendingPrefix = "aidr.notify.trending."
  public static let weeklyPrefix = "aidr.notify.weekly."

  public typealias ImageFetch = @Sendable (URL) async throws -> Data

  private static let log = Logger(subsystem: "oneni.aidr.app", category: "notify")

  private let center: NotificationCentering
  private let fetchImage: ImageFetch
  private let now: () -> Date
  private let calendar: Calendar
  private let defaults: UserDefaults

  public init(
    center: NotificationCentering = SystemNotificationCenter(),
    fetchImage: @escaping ImageFetch = NotifyScheduler.downloadImage,
    now: @escaping () -> Date = { Date() },
    calendar: Calendar = .current,
    defaults: UserDefaults = .standard
  ) {
    self.center = center
    self.fetchImage = fetchImage
    self.now = now
    self.calendar = calendar
    self.defaults = defaults
  }

  // MARK: Permission

  public func authorization() async -> NotifyAuthorization { await center.authorization() }

  /// Asks the system only when it has not been asked. True when notifications may be delivered.
  public func enable() async -> Bool {
    switch await center.authorization() {
    case .authorized: true
    case .denied: false
    case .notDetermined: await center.requestAuthorization()
    }
  }

  /// Bumped by every schedule and every cancel. A run that finds it changed
  /// while it was downloading images has been replaced or cancelled and drops
  /// its requests instead of writing them over the newer state.
  private var generation = 0
  /// The generation of the last cancel: a run at or below it started before the reader turned the notification off.
  private var cancelledGeneration = 0

  public func cancelDaily() {
    generation += 1
    cancelledGeneration = generation
    defaults.removeObject(forKey: Self.dailySignatureKey)
    center.removePending(Self.dailyIDs)
  }

  // MARK: Scheduling

  /// Replaces the pending daily requests. Returns what was added. One run at a
  /// time: a new call supersedes the one in flight (it finds its token stale
  /// and writes nothing), so an older edition cannot finish last and win.
  /// A cancelled caller (a background task that expired) writes nothing either.
  @discardableResult
  public func scheduleDaily(feed: Feed?, lang: Lang, minutes: Int) async -> [UNNotificationRequest] {
    await run(feed: feed, lang: lang, minutes: minutes, requireEnabled: false)
  }

  // MARK: Banners after a fetch

  /// A banner as soon as a refresh finds a newer edition (`NotifyMemory.editionReady`).
  public func noteEditionReady(feed: Feed, lang: Lang) async {
    guard
      let notice = NotifyMemory.editionReady(
        feed: feed, lang: lang, now: now(), timeZone: calendar.timeZone, defaults: defaults)
    else { return }
    guard NotifyPrefs.enabled(defaults), NotifyPrefs.editionReady(defaults) else { return }
    await post(notice, id: Self.editionReadyPrefix + (feed.tldr?.date ?? ""), allowed: { NotifyPrefs.editionReady($0) })
  }

  /// One banner for a story the Telegram channel posted as trending in `lang`
  /// since the last refresh (`NotifyMemory.trending`).
  public func noteTrending(feed: Feed, lang: Lang) async {
    guard let notice = NotifyMemory.trending(feed: feed, lang: lang, now: now(), defaults: defaults) else { return }
    guard NotifyPrefs.enabled(defaults), NotifyPrefs.trending(defaults) else { return }
    await post(notice, id: Self.trendingPrefix + (notice.storyID ?? ""), allowed: { NotifyPrefs.trending($0) })
  }

  /// One banner when last week's edition is out, once per week and language.
  /// `fetch` reads /api/week/:week and runs only when the banner may be shown
  /// and the week was not looked for in the last `NotifyMemory.weeklyInterval`.
  /// With the kind off the week is passed over, so turning it on later does
  /// not announce an old issue. A failed fetch is logged and tried again later.
  public func noteWeekly(lang: Lang, fetch: @MainActor (String) async throws -> ArchiveWeekEdition?) async {
    let at = now()
    guard let week = NotifyMemory.weeklyDue(lang: lang, now: at, defaults: defaults) else { return }
    guard NotifyPrefs.enabled(defaults), NotifyPrefs.weekly(defaults), await center.authorization() == .authorized else {
      NotifyMemory.markWeek(week, lang: lang, defaults: defaults)
      return
    }
    NotifyMemory.markWeekChecked(lang: lang, now: at, defaults: defaults)
    let edition: ArchiveWeekEdition?
    do {
      edition = try await fetch(week)
    } catch {
      Self.log.error("weekly check failed: \(error.localizedDescription, privacy: .public)")
      return
    }
    guard let edition, edition.week == week, !edition.isProvisional,
      let notice = NotifyContent.weekly(edition, lang: lang)
    else { return }
    NotifyMemory.markWeek(week, lang: lang, defaults: defaults)
    await post(notice, id: Self.weeklyPrefix + week, allowed: { NotifyPrefs.weekly($0) })
  }

  /// Posts at once. The switches are read again after the picture downloads,
  /// so turning a kind off mid-refresh sticks. A failed add is logged, not thrown.
  private func post(_ notice: NotifyContent, id: String, allowed: (UserDefaults) -> Bool) async {
    guard await center.authorization() == .authorized else { return }
    let content = await makeContent(notice)
    guard NotifyPrefs.enabled(defaults), allowed(defaults) else { return }
    do {
      try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    } catch {
      Self.log.error("\(id, privacy: .public) failed: \(error.localizedDescription, privacy: .public)")
    }
  }

  /// Reschedules when the reader turned the daily notification on and the system allows it.
  /// The switch is read again after the images download, so turning it off
  /// while a refresh is mid-flight sticks. When the four requests would say
  /// exactly what the last schedule wrote, nothing is downloaded or replaced.
  public func rescheduleIfEnabled(feed: Feed?, lang: Lang) async {
    guard NotifyPrefs.enabled(defaults), await center.authorization() == .authorized else { return }
    guard NotifyPrefs.daily(defaults) else {
      cancelDaily()
      return
    }
    await run(feed: feed, lang: lang, minutes: NotifyPrefs.minutes(defaults), requireEnabled: true)
  }

  private func run(feed: Feed?, lang: Lang, minutes: Int, requireEnabled: Bool) async -> [UNNotificationRequest] {
    generation += 1
    let token = generation
    return await perform(feed: feed, lang: lang, minutes: minutes, requireEnabled: requireEnabled, token: token)
  }

  private func perform(
    feed: Feed?, lang: Lang, minutes: Int, requireEnabled: Bool, token: Int
  ) async -> [UNNotificationRequest] {
    let fires = fireDates(minutes: minutes, count: Self.dailyIDs.count)
    let planned = fires.enumerated().map { index, fire -> (fire: Date, content: NotifyContent) in
      if index == 0, let feed, let edition = NotifyContent.edition(feed, lang: lang),
        NotifyContent.isCurrent(editionDate: feed.tldr?.date ?? "", fire: fire, timeZone: calendar.timeZone)
      {
        return (fire, edition)
      }
      return (fire, NotifyContent.generic(for: fire, lang: lang, timeZone: calendar.timeZone))
    }
    let signature = Self.signature(planned, timeZone: calendar.timeZone)
    if requireEnabled, defaults.string(forKey: Self.dailySignatureKey) == signature { return [] }
    var requests: [UNNotificationRequest] = []
    for (index, plan) in planned.enumerated() {
      var parts = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: plan.fire)
      parts.calendar = calendar
      parts.timeZone = calendar.timeZone
      let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
      requests.append(
        UNNotificationRequest(
          identifier: Self.dailyIDs[index], content: await makeContent(plan.content), trigger: trigger))
    }
    // Nothing below may be replaced by a later caller before it is checked:
    // an image download is the long part, and it is over.
    guard token == generation, !Task.isCancelled, !requireEnabled || (NotifyPrefs.enabled(defaults) && NotifyPrefs.daily(defaults))
    else {
      Self.discardAttachments(requests)
      return []
    }
    defaults.removeObject(forKey: Self.dailySignatureKey)
    center.removePending(Self.dailyIDs)
    var added: [UNNotificationRequest] = []
    for request in requests {
      guard token == generation, !Task.isCancelled else { break }
      do {
        try await center.add(request)
        added.append(request)
      } catch {
        Self.log.error("could not schedule \(request.identifier, privacy: .public): \(error.localizedDescription, privacy: .public)")
      }
    }
    Self.discardAttachments(requests.filter { request in !added.contains { $0 === request } })
    // The reader turned the notification off while the last add was in flight.
    if token <= cancelledGeneration {
      center.removePending(Self.dailyIDs)
    } else if added.count == requests.count, token == generation {
      defaults.set(signature, forKey: Self.dailySignatureKey)
    }
    return added
  }

  /// Everything the four requests say and when they fire, in the time zone they fire in.
  static func signature(_ planned: [(fire: Date, content: NotifyContent)], timeZone: TimeZone) -> String {
    let lines = planned.map { plan in
      let c = plan.content
      return [
        String(plan.fire.timeIntervalSince1970), c.title, c.subtitle ?? "", c.body, c.threadID, c.storyID ?? "",
        c.imageURLs.map(\.absoluteString).joined(separator: " "),
      ].joined(separator: "\u{1F}")
    }
    return ([timeZone.identifier] + lines).joined(separator: "\n")
  }

  /// A picture written for a request that was never added would stay in the temp folder.
  private static func discardAttachments(_ requests: [UNNotificationRequest]) {
    for request in requests {
      for attachment in request.content.attachments { try? FileManager.default.removeItem(at: attachment.url) }
    }
  }

  /// "Send a test now": the same content, in two seconds. False when nothing was scheduled.
  public func sendTest(feed: Feed?, lang: Lang) async -> Bool {
    guard await center.authorization() == .authorized else { return false }
    let content =
      feed.flatMap { NotifyContent.edition($0, lang: lang) }
      ?? .generic(for: now(), lang: lang, timeZone: calendar.timeZone)
    let request = UNNotificationRequest(
      identifier: Self.testID, content: await makeContent(content),
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: 2, repeats: false))
    do {
      try await center.add(request)
      return true
    } catch {
      Self.log.error("test notification failed: \(error.localizedDescription, privacy: .public)")
      return false
    }
  }

  /// The next `count` occurrences of the chosen time, one per day.
  func fireDates(minutes: Int, count: Int) -> [Date] {
    let minutes = NotifyPrefs.clamp(minutes)
    let time = DateComponents(hour: minutes / 60, minute: minutes % 60, second: 0)
    guard let first = calendar.nextDate(after: now(), matching: time, matchingPolicy: .nextTime) else { return [] }
    return (0..<count).compactMap { calendar.date(byAdding: .day, value: $0, to: first) }
  }

  // MARK: Content

  private func makeContent(_ content: NotifyContent) async -> UNMutableNotificationContent {
    let out = UNMutableNotificationContent()
    out.title = content.title
    if let subtitle = content.subtitle { out.subtitle = subtitle }
    out.body = content.body
    out.threadIdentifier = content.threadID
    out.relevanceScore = content.relevance
    out.interruptionLevel = content.level == .passive ? .passive : .active
    out.sound = .default
    if let id = content.storyID { out.userInfo = [NotifyContent.userInfoStoryKey: id] }
    out.attachments = await attachment(from: content.imageURLs)
    return out
  }

  /// The first image that downloads and decodes. A notification without a
  /// picture is better than none, so a failure here is logged, not thrown.
  private func attachment(from urls: [URL]) async -> [UNNotificationAttachment] {
    for url in urls {
      do {
        let data = try await fetchImage(url)
        let attachment = try await Self.makeAttachment(from: data)
        return [attachment]
      } catch {
        Self.log.error("no banner image from \(url.host() ?? "?", privacy: .public): \(error.localizedDescription, privacy: .public)")
      }
    }
    return []
  }

  /// JPEG bytes no wider than `maxSide`. Publisher images are often WebP, which a
  /// notification attachment rejects, and can be several MB. ImageIO decodes
  /// straight to the target size, so the full bitmap is never built; it is
  /// nonisolated so the work stays off the main actor.
  nonisolated public static func jpegData(from data: Data, maxSide: CGFloat = 1024) throws -> Data {
    let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
    guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions) else {
      throw NotifyError.undecodableImage
    }
    // Never enlarge: the thumbnail size is a cap, not a target.
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let width = (properties?[kCGImagePropertyPixelWidth] as? NSNumber).map { CGFloat($0.doubleValue) } ?? maxSide
    let height = (properties?[kCGImagePropertyPixelHeight] as? NSNumber).map { CGFloat($0.doubleValue) } ?? maxSide
    let thumbnailOptions: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: min(maxSide, max(width, height, 1)),
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary),
      image.width > 0, image.height > 0
    else { throw NotifyError.undecodableImage }
    let output = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
      throw NotifyError.undecodableImage
    }
    let encodeOptions: [CFString: Any] = [
      kCGImageDestinationLossyCompressionQuality: 0.8,
      kCGImageDestinationBackgroundColor: CGColor(gray: 1, alpha: 1),
    ]
    CGImageDestinationAddImage(destination, image, encodeOptions as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { throw NotifyError.undecodableImage }
    return output as Data
  }

  /// A uniquely named temp file: the system moves it when the request is added.
  /// Async and nonisolated: decoding and writing run off the main actor.
  nonisolated static func makeAttachment(from data: Data) async throws -> UNNotificationAttachment {
    let jpeg = try jpegData(from: data)
    let directory = FileManager.default.temporaryDirectory.appending(path: "aidr-notify", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let file = directory.appending(path: "\(UUID().uuidString).jpg")
    try jpeg.write(to: file)
    return try UNNotificationAttachment(identifier: "image", url: file)
  }

  nonisolated public static func downloadImage(_ url: URL) async throws -> Data {
    var request = URLRequest(url: url)
    request.timeoutInterval = 10
    let (data, response) = try await URLSession.shared.data(for: request)
    guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
      throw URLError(.badServerResponse)
    }
    return data
  }
}
