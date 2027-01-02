import Foundation
import ImageIO
import UniformTypeIdentifiers
import UserNotifications
import os

public enum NotifyAuthorization: Sendable, Equatable {
  case notDetermined, denied, authorized

  public func keepsSwitchOn(_ isOn: Bool) -> Bool { isOn && self == .authorized }
}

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

@MainActor
public final class NotifyScheduler {
  public static let shared = NotifyScheduler()

  public static let dailyIDs = ["aidr.daily", "aidr.daily.1", "aidr.daily.2", "aidr.daily.3"]
  nonisolated public static let testID = "aidr.test"
  static let dailySignatureKey = "aidr.notify.daily.signature"
  public static let editionReadyPrefix = "aidr.notify.edition."
  public static let trendingPrefix = "aidr.notify.trending."
  public static let weeklyPrefix = "aidr.notify.weekly."

  public typealias ImageFetch = @Sendable (URL) async throws -> Data

  private static let log = Logger(subsystem: "oneni.aidr.app", category: "notify")

  private let center: NotificationCentering
  private let fetchImage: ImageFetch
  private let now: () -> Date
  let calendar: Calendar
  private let defaults: UserDefaults

  public init(
    center: NotificationCentering = SystemNotificationCenter(),
    fetchImage: @escaping ImageFetch = NotifyScheduler.downloadImage,
    now: @escaping () -> Date = { Date() },
    calendar: Calendar = .autoupdatingCurrent,
    defaults: UserDefaults = .standard
  ) {
    self.center = center
    self.fetchImage = fetchImage
    self.now = now
    self.calendar = calendar
    self.defaults = defaults
  }

  // MARK: While the app is open

  /// Silent, in Notification Center only (DESIGN.md, Notifications), for local requests and the
  /// server's pushes alike. The Debug test still shows a banner: it is all the tester is waiting for.
  nonisolated public static func foregroundOptions(identifier: String) -> UNNotificationPresentationOptions {
    identifier == testID ? [.banner, .list, .sound] : [.list]
  }

  // MARK: Permission

  public func authorization() async -> NotifyAuthorization { await center.authorization() }

  public func enable() async -> Bool {
    switch await center.authorization() {
    case .authorized: true
    case .denied: false
    case .notDetermined: await center.requestAuthorization()
    }
  }

  private var generation = 0
  private var cancelledGeneration = 0

  public func cancelDaily() {
    generation += 1
    cancelledGeneration = generation
    defaults.removeObject(forKey: Self.dailySignatureKey)
    center.removePending(Self.dailyIDs)
  }

  // MARK: Scheduling

  @discardableResult
  public func scheduleDaily(feed: Feed?, lang: Lang, minutes: Int) async -> [UNNotificationRequest] {
    await run(feed: feed, lang: lang, minutes: minutes, requireEnabled: false)
  }

  // MARK: Banners after a fetch

  public func noteEditionReady(feed: Feed, lang: Lang) async {
    guard
      let notice = NotifyMemory.editionReady(
        feed: feed, lang: lang, now: now(), timeZone: calendar.timeZone, defaults: defaults)
    else { return }
    guard NotifyPrefs.enabled(defaults), NotifyPrefs.editionReady(defaults) else { return }
    await post(notice, id: Self.editionReadyPrefix + (feed.tldr?.date ?? ""), allowed: { NotifyPrefs.editionReady($0) })
  }

  public func noteTrending(feed: Feed, lang: Lang) async {
    guard let notice = NotifyMemory.trending(feed: feed, lang: lang, now: now(), defaults: defaults) else { return }
    guard NotifyPrefs.enabled(defaults), NotifyPrefs.trending(defaults) else { return }
    // The server pushes trending to this iPhone, so a local banner would say it twice.
    guard !PushRegistrar.serverSends("trending", defaults: defaults) else { return }
    await post(notice, id: Self.trendingPrefix + (notice.storyID ?? ""), allowed: { NotifyPrefs.trending($0) })
  }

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

  private func post(_ notice: NotifyContent, id: String, allowed: (UserDefaults) -> Bool) async {
    guard await center.authorization() == .authorized else { return }
    let content = await makeContent(notice)
    guard NotifyPrefs.enabled(defaults), allowed(defaults) else { return }
    let when = NotifyWindow.read(defaults).nextOpen(onOrAfter: now(), calendar: calendar)
    let trigger = trigger(at: when)
    do {
      try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    } catch {
      Self.log.error("\(id, privacy: .public) failed: \(error.localizedDescription, privacy: .public)")
    }
  }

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
    let signature = Self.signature(planned, calendar: calendar)
    if requireEnabled, defaults.string(forKey: Self.dailySignatureKey) == signature { return [] }
    var requests: [UNNotificationRequest] = []
    for (index, plan) in planned.enumerated() {
      requests.append(
        UNNotificationRequest(
          identifier: Self.dailyIDs[index], content: await makeContent(plan.content), trigger: clockTrigger(plan.fire)))
    }
    guard token == generation, !Task.isCancelled, !requireEnabled || (NotifyPrefs.enabled(defaults) && NotifyPrefs.daily(defaults))
    else {
      Self.discardAttachments(requests)
      return []
    }
    defaults.removeObject(forKey: Self.dailySignatureKey)
    // Adding an id replaces its pending request, so no morning is ever left without one. The slow
    // part is over: a background task that expires now still finishes, or old and new days would mix.
    center.removePending(Array(Self.dailyIDs.dropFirst(requests.count)))
    var added: [UNNotificationRequest] = []
    for request in requests {
      guard token == generation else { break }
      do {
        try await center.add(request)
        added.append(request)
      } catch {
        Self.log.error("could not schedule \(request.identifier, privacy: .public): \(error.localizedDescription, privacy: .public)")
      }
    }
    Self.discardAttachments(requests.filter { request in !added.contains { $0 === request } })
    if token <= cancelledGeneration {
      center.removePending(Self.dailyIDs)
    } else if added.count == requests.count, token == generation {
      defaults.set(signature, forKey: Self.dailySignatureKey)
    }
    return added
  }

  static func signature(_ planned: [(fire: Date, content: NotifyContent)], calendar: Calendar) -> String {
    let lines = planned.map { plan in
      let c = plan.content
      return [
        String(plan.fire.timeIntervalSince1970), c.title, c.subtitle ?? "", c.body, c.threadID, c.storyID ?? "",
        c.imageURLs.map(\.absoluteString).joined(separator: " "),
      ].joined(separator: "\u{1F}")
    }
    return (["\(calendar.identifier) \(calendar.timeZone.identifier)"] + lines).joined(separator: "\n")
  }

  private static func discardAttachments(_ requests: [UNNotificationRequest]) {
    for request in requests {
      for attachment in request.content.attachments { try? FileManager.default.removeItem(at: attachment.url) }
    }
  }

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

  func fireDates(minutes: Int, count: Int) -> [Date] {
    let minutes = NotifyPrefs.clamp(minutes)
    let window = NotifyWindow.read(defaults)
    let time = DateComponents(hour: minutes / 60, minute: minutes % 60, second: 0)
    var fires: [Date] = []
    var cursor = now()
    var steps = 0
    while fires.count < count, steps < count + 14 {
      steps += 1
      guard let clock = calendar.nextDate(after: cursor, matching: time, matchingPolicy: .nextTime) else { break }
      cursor = clock
      let when = window.allows(clock, calendar: calendar) ? clock : window.nextOpen(onOrAfter: clock, calendar: calendar)
      guard when > now() else { continue }
      if fires.contains(where: { abs($0.timeIntervalSince(when)) < 60 }) { continue }
      fires.append(when)
    }
    return fires
  }

  /// A banner inside the window goes out now. One outside waits until the window opens.
  private func trigger(at when: Date) -> UNNotificationTrigger? {
    guard when.timeIntervalSince(now()) >= 60 else { return nil }
    return clockTrigger(when)
  }

  /// The parts name no time zone and no calendar, so iOS reads them on the phone's clock when the
  /// time comes: a request made for 07:00 at home still arrives at 07:00 after a flight.
  private func clockTrigger(_ date: Date) -> UNCalendarNotificationTrigger {
    UNCalendarNotificationTrigger(
      dateMatching: calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date), repeats: false)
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

  nonisolated public static func jpegData(from data: Data, maxSide: CGFloat = 1024) throws -> Data {
    let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
    guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions) else {
      throw NotifyError.undecodableImage
    }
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
