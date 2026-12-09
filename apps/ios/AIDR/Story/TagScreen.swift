import AIDRKit
import SwiftUI

/// The stories of the saved feed that carry one tag, in the reader's language.
struct TagScreen: View {
  let name: String
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore
  /// Nil until the saved feed has been read.
  @State private var stories: [TodayStory]?
  @State private var learned: [String] = []

  var body: some View {
    Group {
      if let stories {
        if stories.isEmpty {
          ContentUnavailableView(
            lang == .vi ? "Chưa có tin với #\(name)" : "No stories with #\(name)",
            systemImage: "number",
            description: Text(
              lang == .vi
                ? "Các tin đã lưu trên máy không có thẻ này."
                : "None of the stories saved on this phone has this tag.")
          )
          .accessibilityIdentifier("tag-empty")
        } else {
          ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
              ForEach(Array(stories.enumerated()), id: \.element.id) { index, story in
                StoryRow(
                  story: story, learned: learned, lang: lang, identifier: "tag-row-\(index + 1)",
                  neighbors: stories.map(\.id))
              }
            }
          }
        }
      } else {
        ProgressView()
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Palette.background)
    .navigationTitle("#\(name)")
    .navigationBarTitleDisplayMode(.inline)
    // Rows push onto whichever stack shows this screen.
    .environment(\.storyOpener, nil)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("tag-screen")
    .task(id: "\(name)|\(lang.rawValue)|\(prefsStore.prefs.bilingual)") { await load() }
  }

  private func load() async {
    let saved = await ContentClient.live.savedFeed()
    if Task.isCancelled { return }
    guard let feed = saved?.value else {
      stories = []
      return
    }
    learned = feed.learnedKeywords
    stories = StoryDetail.tagged(feed, tag: name, lang: lang, bilingual: prefsStore.prefs.bilingual)
  }
}
