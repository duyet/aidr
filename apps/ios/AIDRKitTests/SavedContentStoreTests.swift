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
    #expect(models.query() == "lang=vi&limit=50", "no days: that would be the old 14-day window")
    var picked = ModelFilter()
    picked.tier = .flagship
    picked.labs = ["qwen", "fernlab"]
    picked.weights = .closed
    picked.context = .m1
    let flagship = try #require(ContentClient.request(api, .models(.en, picked)).url)
    #expect(flagship.query() == "lang=en&limit=50&filter=flagship&labs=fernlab,qwen&weights=closed&ctx_min=1000000")
    var upstream = ModelFilter()
    upstream.tier = .upstream
    upstream.size = .small
    let older = try #require(ContentClient.modelsRequest(api, .vi, filter: upstream, before: "2026-11-30").url)
    #expect(older.query() == "lang=vi&limit=50&filter=upstream&params_max=10&before=2026-11-30", "the cursor follows the filter")
  }

  @Test func eachFilterKeepsItsOwnSavedFirstPage() async throws {
    try save("models", as: .models(.vi))
    var picked = ModelFilter()
    picked.tier = .flagship
    let flagship = SavedContentStore<ModelReleasesPage>.models(.vi, filter: picked, content: offline())
    await flagship.load()
    #expect(flagship.value == nil, "the unfiltered copy is not shown under a filter")
    #expect(ContentKey.models(.vi).fileName == "vi")
    let name = try #require(picked.cacheName)
    #expect(ContentKey.models(.vi, picked).fileName == "vi-\(name)")
  }
}
