import AIDRKit
import Foundation
import Testing

struct StoryDetailTests {
  func story() throws -> Item { try APIClient.decode(Item.self, from: Fixtures.data("story")) }

  func item(_ json: String) throws -> Item { try APIClient.decode(Item.self, from: Data(json.utf8)) }

  // MARK: Meta line

  private var later: Date { Date(timeIntervalSince1970: 1_795_797_467 + 23 * 3600) }

  @Test func metaLineReadsTopicAndAgeOnly() throws {
    let story = try story()
    let vi = StoryDetail.meta(story, lang: .vi, now: later)
    #expect(vi.topic == "Tác nhân")
    #expect(vi.parts == ["23 giờ"])
    let en = StoryDetail.meta(story, lang: .en, now: later)
    #expect(en.topic == "Agents")
    #expect(en.parts == ["23h"])
    #expect(vi.topicColor == Topic.color(forCategory: "Agents"))
  }

  @Test func metaLineHasNoClockAndNoCapitals() throws {
    let story = try story()
    for lang in [Lang.en, .vi] {
      let line = StoryDetail.meta(story, lang: lang, now: later)
      let text = ([line.topic].compactMap { $0 } + line.parts).joined(separator: " ")
      #expect(!text.contains(":"), "a clock leaked into the meta line: \(text)")
      #expect(line.parts.allSatisfy { $0 == $0.lowercased() }, "the parts are not capitalised: \(line.parts)")
    }
  }

  @Test func theSourceCountIsTheRowsOfTheSheet() throws {
    let story = try story()
    let groups = StoryDetail.sources(story)
    #expect(StoryDetail.sourceCount(story) == groups.main.count + groups.more.count)
    #expect(StoryDetail.sourceCount(story) == 8)
  }

  @Test func anUnknownCategoryKeepsItsOwnName() throws {
    let other = try item(#"{"id":"abcdef123","url":"https://a.b/x","title":"T","category":"Robotics"}"#)
    #expect(StoryDetail.meta(other, lang: .vi).topic == "Robotics")
  }

  @Test func aStoryWithNoDateHasNoParts() throws {
    let one = try item(#"{"id":"abcdef123","url":"https://a.b/x","title":"T","sources":[{"kind":"source","url":"https://a.b/x"}]}"#)
    #expect(StoryDetail.meta(one, lang: .en).parts.isEmpty)
  }

  // MARK: Videos and tags

  @Test func onlyPlayableHTTPSVideosAreKept() throws {
    let story = try item(
      #"""
      {"id":"abcdef123","url":"https://a.b/x","title":"T","media_manifest":{"version":1,"assets":[
        {"type":"video","url":"https://openrouter.ai/state-of-ai-2026.json"},
        {"type":"video","url":"https://openrouter.ai/state-of-ai/2026/llms.txt"},
        {"type":"video","url":"https://volume.vox-cdn.com/embed/64b528052?autoplay=false"},
        {"type":"video","url":"http://a.b/plain.mp4"},
        {"type":"image","url":"https://a.b/not-a-video.mp4"},
        {"type":"video","url":"https://a.b/one.MP4?x=1","poster_url":"https://a.b/one.png"},
        {"type":"video","url":"https://a.b/one.MP4?x=1"},
        {"type":"video","url":"https://a.b/two.m3u8"},
        {"type":"video","url":"https://a.b/three.mov"},
        {"type":"video","url":"https://a.b/four.m4v"}
      ]}}
      """#)
    let videos = StoryDetail.videos(story)
    #expect(videos.map(\.url.lastPathComponent) == ["one.MP4", "two.m3u8", "three.mov", "four.m4v"])
    #expect(videos.first?.poster?.absoluteString == "https://a.b/one.png")
    #expect(videos.last?.poster == nil)
  }

  // MARK: Headline and summary

  @Test func headlineMarksAnEnglishOriginalOnAVietnameseStory() throws {
    let story = try story()
    let own = try #require(StoryDetail.headline(story, lang: .vi))
    #expect(own.text == story.titleVi)
    #expect(!own.isOriginal)
    let untranslated = try item(#"{"id":"abcdef123","url":"https://a.b","title":"Only English","title_vi":null}"#)
    let original = try #require(StoryDetail.headline(untranslated, lang: .vi))
    #expect(original.text == "Only English")
    #expect(original.isOriginal)
    let english = try #require(StoryDetail.headline(untranslated, lang: .en))
    #expect(english.text == "Only English")
    #expect(!english.isOriginal)
  }

  @Test func englishNeverReceivesVietnamese() throws {
    let onlyVi = try item(#"{"id":"abcdef123","url":"https://a.b","title":"","title_vi":"Chỉ tiếng Việt"}"#)
    #expect(StoryDetail.headline(onlyVi, lang: .en) == nil)
  }

  @Test func wireMarkersAreStrippedButPlainWordsAreNot() {
    #expect(StoryDetail.stripTitleMarker("Update: OpenAI ships a model") == "OpenAI ships a model")
    #expect(StoryDetail.stripTitleMarker("BREAKING NEWS: Nvidia earnings") == "Nvidia earnings")
    #expect(StoryDetail.stripTitleMarker("Cập nhật: Claude mới") == "Claude mới")
    #expect(StoryDetail.stripTitleMarker("Update to Gemini lands") == "Update to Gemini lands")
    #expect(StoryDetail.stripTitleMarker("Update:") == "Update:")
  }

  @Test func summaryNeverFallsBackToTheOtherLanguage() throws {
    let story = try story()
    #expect(!StoryDetail.summary(story, lang: .vi).isEmpty)
    #expect(StoryDetail.summaryText(story, lang: .vi) == story.summaryVi)
    let englishOnly = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T","summary":"English only","summary_vi":null}"#)
    #expect(StoryDetail.summary(englishOnly, lang: .vi).isEmpty)
    #expect(StoryDetail.summary(englishOnly, lang: .en) == ["English only"])
  }

  @Test func paragraphsSplitOnBlankLines() {
    #expect(StoryDetail.paragraphs("One.\n\n\nTwo.\nStill two.\n\n  \n\nThree.") == ["One.", "Two.\nStill two.", "Three."])
    #expect(StoryDetail.paragraphs(nil).isEmpty)
  }

  // MARK: Byline and sources

  @Test func bylineNamesThePublisherHostWithoutWww() throws {
    let story = try story()
    #expect(StoryDetail.byline(story, lang: .vi) == "Từ marketbrief.now")
    #expect(StoryDetail.byline(story, lang: .en) == "From marketbrief.now")
    let signed = try item(
      #"{"id":"abcdef123","url":"https://www.wsj.com/a","title":"T","sources":[{"kind":"source","author":"Berber Jin","url":"https://www.wsj.com/a"}]}"#)
    #expect(StoryDetail.byline(signed, lang: .en) == "By Berber Jin · wsj.com")
    #expect(StoryDetail.byline(signed, lang: .vi) == "Từ Berber Jin · wsj.com")
  }

  @Test func sourcesListTheArticleAndSourceRowsThenFoldTheRest() throws {
    let story = try story()
    let groups = StoryDetail.sources(story)
    #expect(groups.main.map(\.label) == ["marketbrief.now", "@jakozloski", "@jakozloski", "huggingnews", "@hn"])
    #expect(groups.more.map(\.kind) == ["support", "support", "discussion"])
    #expect(groups.more.map(\.label) == ["@mark_k", "@johnennis", "doctoboggan"])
    #expect(groups.main[1].quote?.hasPrefix("Claude silently added rules") == true)
    #expect(groups.main.allSatisfy { $0.url != nil })
    #expect(Set((groups.main + groups.more).map(\.id)).count == groups.main.count + groups.more.count)
  }

  @Test func theSameLinkIsListedOnce() throws {
    let twice = try item(
      #"{"id":"abcdef123","url":"https://a.b/x","title":"T","sources":[{"kind":"source","author":"Ann","url":"https://a.b/x"},{"kind":"source","author":"Ann","url":"https://a.b/x"}]}"#)
    #expect(StoryDetail.sources(twice).main.map(\.label) == ["Ann"])
  }

  @Test func onlyWebLinksCanOpenInSafari() {
    #expect(StoryDetail.safeURL("https://aidr.today/submit") != nil)
    #expect(StoryDetail.safeURL("javascript:alert(1)") == nil)
    #expect(StoryDetail.safeURL("file:///etc/passwd") == nil)
    #expect(StoryDetail.safeURL("  ") == nil)
    #expect(StoryDetail.safeURL(nil) == nil)
    #expect(StoryDetail.publisherHost(URL(string: "https://www.Techmeme.com/x")) == "techmeme.com")
  }

  // MARK: Language columns

  @Test func aColumnCountsOnlyItsOwnTitleOrSummary() throws {
    let story = try story()
    #expect(StoryDetail.hasText(story, lang: .vi))
    #expect(StoryDetail.hasText(story, lang: .en))
    let english = try item(#"{"id":"abcdef123","url":"https://a.b","title":"Only English","summary":"Text."}"#)
    #expect(!StoryDetail.hasText(english, lang: .vi))
    #expect(StoryDetail.hasText(english, lang: .en))
    let summaryOnly = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T","summary_vi":"Tóm tắt."}"#)
    #expect(StoryDetail.hasText(summaryOnly, lang: .vi))
    let blank = try item(#"{"id":"abcdef123","url":"https://a.b","title":"","title_vi":"Chỉ tiếng Việt","summary":"  "}"#)
    #expect(!StoryDetail.hasText(blank, lang: .en))
  }

  // MARK: Pictures

  @Test func picturesStartWithTheHeroAndListEachImageOnce() throws {
    let story = try item(
      #"{"id":"abcdef123","url":"https://a.b","title":"T","image_url":"https://img.example/hero.png","media_manifest":{"version":1,"assets":[{"type":"image","url":"https://img.example/hero.png"},{"type":"video","url":"https://v.example/clip.mp4","poster_url":"https://v.example/poster.jpg"},{"type":"image","url":"https://img.example/second.jpg"},{"type":"image","url":"javascript:alert(1)"}]}}"#)
    #expect(story.media.count == 4)
    #expect(
      StoryDetail.media(story).compactMap { $0.still?.absoluteString }
        == ["https://img.example/hero.png", "https://v.example/poster.jpg", "https://img.example/second.jpg"],
      "the hero once, the video by its poster, the unsafe URL dropped")
  }

  @Test func aStoryWithNoManifestHasOnlyItsHero() throws {
    let story = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T","image_url":"https://img.example/hero.png"}"#)
    #expect(StoryDetail.media(story) == [.picture(URL(string: "https://img.example/hero.png")!)])
    let bare = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T"}"#)
    #expect(StoryDetail.media(bare).isEmpty)
  }

  @Test func aBrokenManifestKeepsTheStory() throws {
    let story = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T","media_manifest":"oops"}"#)
    #expect(story.title == "T")
    #expect(story.media.isEmpty)
  }

  // MARK: Viewer and hero

  @Test func theViewerStartsOnTheHeroThenMixesTheRestWithoutPosterCopies() throws {
    let story = try item(
      #"{"id":"abcdef123","url":"https://a.b","title":"T","image_url":"https://img.example/hero.png","media_manifest":{"version":1,"assets":[{"type":"image","url":"https://img.example/poster.jpg"},{"type":"video","url":"https://v.example/clip.mp4","poster_url":"https://img.example/poster.jpg"},{"type":"video","url":"https://v.example/embed"},{"type":"image","url":"https://img.example/second.jpg"}]}}"#)
    let media = StoryDetail.media(story)
    #expect(media.map(\.isVideo) == [false, true, false])
    #expect(
      media.compactMap { $0.still?.absoluteString }
        == ["https://img.example/hero.png", "https://img.example/poster.jpg", "https://img.example/second.jpg"])
    #expect(StoryDetail.heroSources(story).first?.absoluteString == "https://img.example/hero.png")
  }

  @Test func theViewerOpensOnWhatTheHeroShows() throws {
    let story = try item(
      #"{"id":"abcdef123","url":"https://a.b","title":"T","image_url":"https://img.example/hero.png","media_manifest":{"version":1,"assets":[{"type":"image","url":"https://img.example/second.jpg"},{"type":"video","url":"https://v.example/clip.mp4","poster_url":"https://img.example/poster.jpg"}]}}"#)
    let media = StoryDetail.media(story)
    #expect(media.map(\.isVideo) == [false, false, true])
    #expect(StoryDetail.startPage(media, hero: URL(string: "https://img.example/hero.png")) == 0)
    #expect(StoryDetail.startPage(media, hero: URL(string: "https://img.example/poster.jpg")) == 2)
    #expect(StoryDetail.startPage(media, hero: nil) == 0)
    #expect(StoryDetail.startPage(media, hero: URL(string: "https://img.example/gone.jpg")) == 0)
  }

  @Test func aVideoWithNoPictureLendsItsPosterToTheHero() throws {
    let story = try item(
      #"{"id":"abcdef123","url":"https://a.b","title":"T","image_url":"https://img.example/poster.jpg","media_manifest":{"version":1,"assets":[{"type":"video","url":"https://v.example/clip.mp4","poster_url":"https://img.example/poster.jpg"}]}}"#)
    #expect(StoryDetail.media(story).map(\.isVideo) == [true])
    let bare = try item(
      #"{"id":"abcdef123","url":"https://a.b","title":"T","media_manifest":{"version":1,"assets":[{"type":"video","url":"https://v.example/clip.mp4","poster_url":"https://img.example/frame.jpg"}]}}"#)
    #expect(StoryDetail.heroSources(bare).map(\.absoluteString) == ["https://img.example/frame.jpg"])
    let noPoster = try item(
      #"{"id":"abcdef123","url":"https://a.b","title":"T","media_manifest":{"version":1,"assets":[{"type":"video","url":"https://v.example/clip.mp4"}]}}"#)
    #expect(StoryDetail.heroSources(noPoster).isEmpty)
    #expect(StoryDetail.media(noPoster).count == 1, "still reachable from a placeholder hero")
  }

  // MARK: Copy and share

  @Test func copyAIDRMatchesTheWebFormat() throws {
    let story = try story()
    let link = "https://aidr.today/138a03cd?lang=vi&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=aidr-138a03cd"
    #expect(
      StoryShare.copyText(story, lang: .vi)
        == "\(story.titleVi!)\n\nAI;DR: \(story.summaryVi!)\n\n\(link)")
    #expect(StoryShare.copyText(story, lang: .en).hasSuffix("?lang=en&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=aidr-138a03cd"))
  }

  @Test func theSharedStringStartsWithTheHeadlineAndEndsWithTheStoryURL() throws {
    let story = try story()
    let shared = StoryShare.copyText(story, lang: .vi)
    let headline = try #require(StoryDetail.headline(story, lang: .vi)).text
    let url = StoryShare.link(story, lang: .vi, slot: "aidr").absoluteString
    #expect(shared.hasPrefix(headline))
    #expect(url.hasPrefix("https://aidr.today/"))
    #expect(shared.hasSuffix(url))
    let marked = try item(
      #"{"id":"abcdef123456","url":"https://a.b","title":"Update: OpenAI ships a model","summary":"One line."}"#)
    let markedText = StoryShare.copyText(marked, lang: .en)
    #expect(markedText.hasPrefix("OpenAI ships a model"))
    #expect(markedText.hasSuffix(StoryShare.link(marked, lang: .en, slot: "aidr").absoluteString))
  }

  @Test func copyWithoutASummaryIsTitleAndLink() throws {
    let bare = try item(#"{"id":"abcdef123456","url":"https://a.b","title":"Only title","summary":null}"#)
    #expect(
      StoryShare.copyText(bare, lang: .en)
        == "Only title\nhttps://aidr.today/abcdef12?lang=en&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=aidr-abcdef12")
  }

  @Test func pageOpensTheAidrStory() throws {
    let story = try story()
    #expect(StoryShare.page(story, lang: .vi).absoluteString == "https://aidr.today/138a03cd?lang=vi")
  }

  @Test func shareLinkCarriesItsOwnSlot() throws {
    let story = try story()
    #expect(StoryShare.link(story, lang: .vi, slot: "link").absoluteString.hasSuffix("utm_content=link-138a03cd"))
  }

  @Test func aServerCreditReplacesTheFileHost() throws {
    let story = try item(
      #"{"id":"abcdef123","url":"https://www.techmeme.com/x","title":"T","image_credit":"blog.google","image_url":"https://storage.googleapis.com/bucket/plain.png"}"#)
    #expect(StoryDetail.imageCredit(story) == "blog.google")
  }

  @Test func aCdnPictureIsCreditedToTheBlogNotTheFileHost() throws {
    let story = try item(
      #"""
      {"id":"abcdef123","url":"https://www.techmeme.com/261215/p43","title":"Google releases Gemini Decision 2",
       "image_url":"https://storage.googleapis.com/gweb-uniblog-publish-prod/images/gemini-decision-2__key-art.width-1300.png",
       "sources":[
         {"kind":"source","url":"https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-decision-2/"},
         {"kind":"source","url":"https://deepmind.google/blog/gemini-decision-2-a-frontier-decision-model/"}
       ]}
      """#)
    #expect(StoryDetail.imageCredit(story) == "blog.google")
  }

  @Test func aMirroredTweetFileIsCreditedToTheStatus() throws {
    let story = try item(
      #"""
      {"id":"abcdef123","url":"https://marketbrief.now/ai/tesla","title":"T",
       "image_url":"https://static.marketbrief.now/story-media/2132280676263026901/pic-large.jpg",
       "sources":[
         {"kind":"source","url":"https://x.com/SawyerMerritt/status/2132253126686110085"},
         {"kind":"source","url":"https://x.com/elonmusk/status/2132280676263026901"}
       ]}
      """#)
    #expect(StoryDetail.imageCredit(story) == "x.com/elonmusk")
  }

  @Test func aTwitterCdnPictureIsCreditedToTheAccount() throws {
    let story = try item(
      #"""
      {"id":"abcdef123","url":"https://www.techmeme.com/x","title":"T",
       "image_url":"https://pbs.twimg.com/media/abc.jpg",
       "sources":[{"kind":"source","url":"https://x.com/Cloudflare/status/1234567890"}]}
      """#)
    #expect(StoryDetail.imageCredit(story) == "x.com/Cloudflare")
  }

  @Test func shareLinkNeedsOnlyTheId() {
    #expect(
      StoryShare.link(id: "abcdef123456", lang: .en, slot: "link").absoluteString
        == "https://aidr.today/abcdef12?lang=en&utm_source=share&utm_medium=social&utm_campaign=story&utm_content=link-abcdef12")
  }
}
