import Foundation
import Testing

@testable import AIDR
@testable import AIDRKit

/// The paper and model screens read the content cache like every other
/// screen: a saved copy paints with no network and says it is offline, and
/// the model releases keep one copy per language that never stands in for the other.
@MainActor
struct SavedContentStoreTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "saved-" + UUID().uuidString)

  private func offline() -> ContentClient {
    ContentClient(api: APIClient(offline: true, seen: nil), cache: ContentCache(directory: dir))
  }

  /// Saved two hours ago, so a load asks the server and finds it offline.
  private func save(_ fixture: String, as key: ContentKey) throws {
    try ContentCache(directory: dir).write(
      Fixtures.data(fixture), meta: ContentMeta(fetchedAt: Date(timeIntervalSinceNow: -7200)), for: key)
  }

  @Test func savedPapersPaintOfflineAndSaySo() async throws {
    try save("papers", as: .papers)
    let store = SavedContentStore<PapersPage>.papers(offline())
    await store.load()
    #expect(store.value?.papers.first?.date == "2026-12-11")
    #expect(store.refreshFailed, "the screen shows the offline line")
    #expect(store.savedAt.map { $0 < Date(timeIntervalSinceNow: -3600) } == true, "saved when the server last confirmed it")
  }

  @Test func withNothingSavedOfflineIsAFailureNotAnEmptyList() async {
    let store = SavedContentStore<PapersPage>.papers(offline())
    await store.load()
    #expect(store.value == nil && store.refreshFailed)
  }

  @Test func aVietnameseCopyNeverStandsInForEnglish() async throws {
    try save("models", as: .models(.vi))
    let vi = SavedContentStore<ModelReleasesPage>.models(.vi, content: offline())
    await vi.load()
    #expect(vi.value?.releases.isEmpty == false)
    let en = SavedContentStore<ModelReleasesPage>.models(.en, content: offline())
    await en.load()
    #expect(en.value == nil, "English has no saved copy of its own")
  }

  @Test func papersAskInTheFormTheOriginCachesAndModelsNameTheirLanguage() throws {
    let api = APIClient(base: try #require(URL(string: "https://aidr.today")), seen: nil)
    let papers = try #require(ContentClient.request(api, .papers).url)
    #expect(papers.path() == "/api/papers")
    #expect(papers.query() == "limit=30", "language-neutral, no lang")
    let models = try #require(ContentClient.request(api, .models(.vi)).url)
    #expect(models.path() == "/api/models")
    #expect(models.query() == "lang=vi&days=14")
  }
}
