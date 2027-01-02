import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class BriefStore {
  private(set) var feed: Feed?
  private(set) var video: BriefVideo?
  private(set) var isRefreshing = false
  private(set) var refreshFailed = false
  private(set) var readDays: BriefReadDays

  let lang: Lang
  private let content: ContentClient
  private let readDaysStore: BriefReadDaysStore
  private let environment: [String: String]

  init(
    lang: Lang, content: ContentClient = .live,
    readDaysStore: BriefReadDaysStore = BriefReadDaysStore(),
    environment: [String: String] = ProcessInfo.processInfo.environment
  ) {
    self.lang = lang
    self.content = content
    self.readDaysStore = readDaysStore
    self.environment = environment
    feed = content.decodedFeed()?.value
    readDays = readDaysStore.load()
  }

  var deck: BriefDeck {
    guard let feed else { return BriefDeck(pages: [], date: nil, learned: []) }
    return BriefDeck.build(
      feed: feed, lang: lang, video: video, withImages: withImages,
      interests: ReaderPrefsStore.shared.prefs.interests, taste: TasteStore().load(), day: Taste.day(Date()))
  }

  var withImages: Bool { Self.imagesEnabled(environment) }

  nonisolated static func imagesEnabled(
    _ environment: [String: String] = ProcessInfo.processInfo.environment
  ) -> Bool {
    #if DEBUG
    return environment["AIDR_BRIEF_NO_IMAGES"] != "1"
    #else
    return true
    #endif
  }

  func refresh() async {
    if feed == nil, let saved = await content.savedFeed() { feed = saved.value }
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      let loaded = try await content.feed(lang: lang)
      if loaded.value != feed { feed = loaded.value }
      refreshFailed = false
    } catch {
      refreshFailed = true
    }
    await refreshVideo()
  }

  private func refreshVideo() async {
    guard let date = videoDate else { return }
    if let day = feed?.days.first(where: { $0.date == date }), day.videos != nil {
      video = day.video(in: lang)
      return
    }
    do {
      video = try await content.dayVideo(date: date, lang: lang)
    } catch {
      if video?.date != date { video = nil }
    }
  }

  private var videoDate: String? {
    #if DEBUG
    if let date = environment["AIDR_BRIEF_VIDEO_DATE"] { return date }
    #endif
    return feed?.tldr?.date
  }

  func finish(now: Date = .now) {
    readDays.recordFinished(on: BriefReadDays.key(for: now))
    readDaysStore.save(readDays)
  }
}
