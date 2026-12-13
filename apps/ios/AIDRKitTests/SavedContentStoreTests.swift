import Foundation
import Testing

@testable import AIDR
@testable import AIDRKit

@MainActor
struct SavedContentStoreTests {
  let dir = FileManager.default.temporaryDirectory.appending(path: "saved-" + UUID().uuidString)

  private func offline() -> ContentClient {
    ContentClient(api: APIClient(offline: true, seen: nil), cache: ContentCache(directory: dir))
  }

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
    #expect(models.query() == "lang=vi&limit=50&filter=all", "no days: that would be the old 14-day window")
    let flagship = try #require(ContentClient.request(api, .models(.en, .flagship)).url)
    #expect(flagship.query() == "lang=en&limit=50&filter=flagship")
    let older = try #require(ContentClient.modelsRequest(api, .vi, filter: .upstream, before: "2026-11-30").url)
    #expect(older.query() == "lang=vi&limit=50&filter=upstream&before=2026-11-30")
  }

  @Test func eachFilterKeepsItsOwnSavedFirstPage() throws {
    try save("models", as: .models(.vi))
    let flagship = SavedContentStore<ModelReleasesPage>.models(.vi, filter: .flagship, content: offline())
    #expect(flagship.value == nil)
    #expect(ContentKey.models(.vi, .all).fileName == "vi")
    #expect(ContentKey.models(.vi, .flagship).fileName == "vi-flagship")
  }
}
