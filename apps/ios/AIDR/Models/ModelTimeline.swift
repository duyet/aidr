import AIDRKit
import Foundation
import Observation

/// The model history on screen: the saved newest page of the chosen filter, and the older pages
/// the reader asked for. The timeline and a release's own screen share one per language, so a
/// release opened from page three is still found.
@MainActor
@Observable
final class ModelTimeline {
  private static var instances: [Lang: ModelTimeline] = [:]

  static func shared(_ lang: Lang) -> ModelTimeline {
    if let known = instances[lang] { return known }
    let made = ModelTimeline(lang: lang)
    instances[lang] = made
    return made
  }

  let lang: Lang
  private(set) var filter: ModelFilter
  /// What the server said about the history last (it sends it with the first page only), kept while another page loads so
  /// the sheet's Labs list does not blink out.
  private(set) var facets: ModelFacets?
  private(set) var first: SavedContentStore<ModelReleasesPage>
  private(set) var isLoadingMore = false
  private(set) var moreFailed = false
  private var older: ModelReleasesPage?
  @ObservationIgnored private var generation = 0
  @ObservationIgnored private let content: ContentClient

  init(lang: Lang, content: ContentClient = .live, defaults: UserDefaults = .standard) {
    self.lang = lang
    self.content = content
    let saved = defaults.string(forKey: SettingsKey.modelsFilter).map(ModelFilter.init(stored:)) ?? .unfiltered
    filter = saved
    first = SavedContentStore<ModelReleasesPage>.models(lang, filter: saved, content: content)
  }

  var page: ModelReleasesPage? {
    guard let base = first.value else { return nil }
    guard let older else { return base }
    return base.appending(older)
  }

  func select(_ next: ModelFilter) {
    guard next != filter else { return }
    filter = next
    first = SavedContentStore<ModelReleasesPage>.models(lang, filter: next, content: content)
    reset()
  }

  func load(force: Bool = false) async {
    if force { reset() }
    await first.load(force: force)
    if let named = first.value?.facets { facets = named }
  }

  func loadMore() async {
    guard !isLoadingMore, let before = page?.nextBefore else { return }
    isLoadingMore = true
    moreFailed = false
    let token = generation
    do {
      let next = try await content.olderModelReleases(lang, filter: filter, before: before)
      guard token == generation else { return }
      older = older.map { $0.appending(next) } ?? next
    } catch {
      guard token == generation else { return }
      moreFailed = true
    }
    isLoadingMore = false
  }

  private func reset() {
    generation += 1
    older = nil
    isLoadingMore = false
    moreFailed = false
  }
}
