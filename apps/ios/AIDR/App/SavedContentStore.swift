import AIDRKit
import Foundation
import Observation

/// One server list a screen shows: painted from the content cache first, then
/// refreshed. The paper picks and the model releases each use one.
///
/// Built empty: SwiftUI creates a screen's state again with every parent
/// rebuild, so the disk is read in `load`, never in `init`.
@MainActor
@Observable
final class SavedContentStore<Value: Sendable> {
  private(set) var value: Value?
  /// When the server last confirmed the copy on screen, for the offline line.
  private(set) var savedAt: Date?
  /// The last refresh failed; the saved copy, if any, stays on screen.
  private(set) var refreshFailed = false
  private(set) var isRefreshing = false

  @ObservationIgnored private let saved: @MainActor () -> Loaded<Value>?
  @ObservationIgnored private let fetch: @MainActor (_ force: Bool) async throws -> Loaded<Value>

  init(saved: @escaping @MainActor () -> Loaded<Value>?, fetch: @escaping @MainActor (_ force: Bool) async throws -> Loaded<Value>) {
    self.saved = saved
    self.fetch = fetch
  }

  /// Paints the saved copy at once, then asks the server: a copy checked in
  /// the last five minutes is used as is unless `force` (pull to refresh).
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
  static func models(_ lang: Lang, content: ContentClient = .live) -> SavedContentStore<ModelReleasesPage> {
    SavedContentStore(saved: { content.cachedModelReleases(lang) }, fetch: { try await content.modelReleases(lang, force: $0) })
  }
}
