import AIDRKit
import Foundation
import Observation

enum TodayMode {
  case brief, ranked
}

enum EarlierPhase {
  case idle, loading, failed
  case end
}

@MainActor
@Observable
final class TodayStore {
  private(set) var feed: Feed?
  @ObservationIgnored private var index: SearchIndex?
  private(set) var isRefreshing = false
  private(set) var refreshFailed = false
  private(set) var savedAt: Date?

  var mode: TodayMode = .brief
  var tag: String?
  var digestLimit: Int?
  private(set) var earlierDays: [Day] = []
  private(set) var earlierPhase: EarlierPhase = .idle
  /// Stories from every published day for the search field.
  private(set) var searchItems: [Item] = []
  /// Stories from every published day for the topic or tag filter.
  private(set) var filterItems: [Item] = []
  @ObservationIgnored private var searchKey = ""
  @ObservationIgnored private var filterKey = ""

  private let content: ContentClient

  init(content: ContentClient = .live) {
    self.content = content
    if let decoded = content.decodedFeed() {
      adopt(decoded)
    }
  }

  private func adopt(_ loaded: Loaded<Feed>) {
    if loaded.value.days.first?.date != feed?.days.first?.date {
      earlierDays = []
      earlierPhase = .idle
    }
    feed = loaded.value
    index = nil
    savedAt = loaded.meta.validatedAt
  }

  func loadEarlierDay() async {
    guard let feed, let today = feed.days.first?.date, earlierPhase != .loading, earlierPhase != .end else { return }
    let cursor = earlierDays.last?.date ?? today
    if let day = TodayMore.wholeDay(in: feed, before: cursor) {
      earlierDays.append(day)
      earlierPhase = .idle
      return
    }
    earlierPhase = .loading
    do {
      let day = try await content.api.earlierDay(before: cursor)
      guard self.feed?.days.first?.date == today else { return }
      if let day { earlierDays.append(day) }
      earlierPhase = day == nil ? .end : .idle
    } catch {
      guard self.feed?.days.first?.date == today else { return }
      earlierPhase = .failed
    }
  }

  func search(_ query: String, lang: Lang) -> [Item] {
    let local = searchIndex().search(query, lang: lang)
    guard folded(query) == searchKey else { return local }
    var seen = Set(local.map(\.id))
    return local + searchItems.filter { seen.insert($0.id).inserted }
  }

  func loadSearchHistory(_ query: String) async {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let key = folded(trimmed)
    searchKey = key
    guard !key.isEmpty else {
      searchItems = []
      return
    }
    let page = try? await content.api.searchHistory(q: trimmed)
    guard searchKey == key else { return }
    searchItems = page?.days.flatMap(\.items) ?? []
  }

  func loadFilterHistory(tag: String?, topics: Set<ReaderInterest>) async {
    let key = Self.filterKey(tag: tag, topics: topics)
    filterKey = key
    guard !key.isEmpty else {
      filterItems = []
      return
    }
    var found: [Item] = []
    if let tag, !tag.isEmpty {
      if let page = try? await content.api.searchHistory(q: "#\(tag)") {
        found.append(contentsOf: page.days.flatMap(\.items))
      }
    }
    for category in topics.flatMap({ Array($0.categories) }) {
      if let page = try? await content.api.categoryHistory(category) {
        found.append(contentsOf: page.days.flatMap(\.items))
      }
    }
    guard filterKey == key else { return }
    var seen = Set<String>()
    filterItems = found.filter { seen.insert($0.id).inserted }
  }

  private static func filterKey(tag: String?, topics: Set<ReaderInterest>) -> String {
    let names = topics.map(\.rawValue).sorted().joined(separator: ",")
    let tagName = tag ?? ""
    if tagName.isEmpty && names.isEmpty { return "" }
    return "\(tagName)|\(names)"
  }

  private func folded(_ query: String) -> String {
    query.trimmingCharacters(in: .whitespacesAndNewlines).folding(
      options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
  }

  func similar(_ query: String, lang: Lang, to hits: [Item]) -> [Item] {
    searchIndex().similar(query, lang: lang, to: hits)
  }

  func suggestions(_ query: String, lang: Lang) -> [SearchSuggestion] {
    searchIndex().suggestions(for: query, lang: lang)
  }

  private func searchIndex() -> SearchIndex {
    let built = index ?? feed.map(SearchIndex.init(feed:)) ?? SearchIndex()
    index = built
    return built
  }

  func refreshIfStale(lang: Lang) async {
    await refresh(lang: lang, force: false)
  }

  func refresh(lang: Lang) async {
    await refresh(lang: lang, force: true)
  }

  private func refresh(lang: Lang, force: Bool) async {
    if feed == nil, let saved = await content.savedFeed() { adopt(saved) }
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      let loaded = try await content.feed(lang: lang, force: force)
      if loaded.value != feed { adopt(loaded) } else { savedAt = loaded.meta.validatedAt }
      refreshFailed = false
    } catch {
      refreshFailed = true
    }
  }
}
