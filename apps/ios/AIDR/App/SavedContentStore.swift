import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class SavedContentStore<Value: Sendable> {
  private(set) var value: Value?
  private(set) var savedAt: Date?
  private(set) var refreshFailed = false
  private(set) var isRefreshing = false

  @ObservationIgnored private let saved: @MainActor () -> Loaded<Value>?
  @ObservationIgnored private let fetch: @MainActor (_ force: Bool) async throws -> Loaded<Value>

  init(saved: @escaping @MainActor () -> Loaded<Value>?, fetch: @escaping @MainActor (_ force: Bool) async throws -> Loaded<Value>) {
    self.saved = saved
    self.fetch = fetch
  }

  func load(force: Bool = false) async {
    if value == nil, let copy = saved() { adopt(copy) }
    isRefreshing = true
    defer { isRefreshing = false }
    do {
      adopt(try await fetch(force))
      refreshFailed = false
    } catch {
      refreshFailed = true
    }
  }

  private func adopt(_ loaded: Loaded<Value>) {
    value = loaded.value
    savedAt = loaded.meta.validatedAt
  }
}

extension SavedContentStore where Value == PapersPage {
  static func papers(_ content: ContentClient = .live) -> SavedContentStore<PapersPage> {
    SavedContentStore(saved: { content.cachedPapers() }, fetch: { try await content.papers(force: $0) })
  }
}

extension SavedContentStore where Value == ModelReleasesPage {
  static func models(_ lang: Lang, filter: ModelFilter = .unfiltered, content: ContentClient = .live) -> SavedContentStore<ModelReleasesPage> {
    SavedContentStore(
      saved: { content.cachedModelReleases(lang, filter: filter) },
      fetch: { try await content.modelReleases(lang, filter: filter, force: $0) })
  }
}
