import AIDRKit
import Foundation
import Testing

/// The story page reads the way the web's story page does. Fixture: a real
/// story with a Vietnamese title and summary, 7 source rows (one a discussion).
struct StoryDetailTests {
  func story() throws -> Item { try APIClient.decode(Item.self, from: Fixtures.data("story")) }

  func item(_ json: String) throws -> Item { try APIClient.decode(Item.self, from: Data(json.utf8)) }

  // MARK: Meta line

  @Test func metaLineReadsTheAudienceDayAndClockNotTheDeviceZone() throws {
    let story = try story()
    // 1795797467 is 2026-11-27 16:37 UTC, which is 23:37 on the 27th in Ho Chi Minh City.
    let vi = StoryDetail.meta(story, lang: .vi, hour24: true)
    #expect(vi.topic == "TÁC NHÂN")
    #expect(vi.parts == ["27 THG 11, 2026", "23:37", "8 NGUỒN"])
    let en = StoryDetail.meta(story, lang: .en, hour24: true)
    #expect(en.topic == "AGENTS")
    #expect(en.parts == ["NOV 27, 2026", "23:37", "8 SOURCES"])
    #expect(vi.topicColor == Topic.color(forCategory: "Agents"))
  }

  /// The clock follows the phone's 12 or 24 hour setting, in the audience zone.
  @Test func metaClockFollowsTheDevice12HourSetting() throws {
    let story = try story()
    #expect(StoryDetail.meta(story, lang: .en, hour24: false).parts == ["NOV 27, 2026", "11:37 PM", "8 SOURCES"])
  }

  /// The line above the headline and the sources button name one number:
  /// the rows the sheet lists, the article link included.
  @Test func theSourceCountIsTheRowsOfTheSheet() throws {
    let story = try story()
    let groups = StoryDetail.sources(story)
    #expect(StoryDetail.sourceCount(story) == groups.main.count + groups.more.count)
    #expect(StoryDetail.sourceCount(story) == 8)
    #expect(StoryDetail.meta(story, lang: .en).parts.last == "\(StoryDetail.sourceCount(story)) SOURCES")
  }

  @Test func anUnknownCategoryKeepsItsOwnName() throws {
    let other = try item(#"{"id":"abcdef123","url":"https://a.b/x","title":"T","category":"Robotics"}"#)
    #expect(StoryDetail.meta(other, lang: .vi).topic == "ROBOTICS")
  }

  @Test func oneSourceIsSingular() throws {
    let one = try item(#"{"id":"abcdef123","url":"https://a.b/x","title":"T","sources":[{"kind":"source","url":"https://a.b/x"}]}"#)
    #expect(StoryDetail.meta(one, lang: .en).parts == ["1 SOURCE"])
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

  @Test func aTagListsItsStoriesWithATitleInThatLanguage() throws {
    let feed = try Fixtures.feed()
    let tag = try #require(feed.days.flatMap(\.items).flatMap(\.tags).first)
    let en = StoryDetail.tagged(feed, tag: tag.uppercased(), lang: .en)
    #expect(!en.isEmpty)
    #expect(en.allSatisfy { story in story.item.tags.contains { $0.lowercased() == tag.lowercased() } })
    #expect(Set(en.map(\.id)).count == en.count)
    let vi = StoryDetail.tagged(feed, tag: tag, lang: .vi)
    #expect(vi.allSatisfy { $0.title == $0.item.titleVi })
    #expect(StoryDetail.tagged(feed, tag: "no-such-tag", lang: .en).isEmpty)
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
    // English only: the Vietnamese column is missing, even though a VI reader would see the marked original.
    let english = try item(#"{"id":"abcdef123","url":"https://a.b","title":"Only English","summary":"Text."}"#)
    #expect(!StoryDetail.hasText(english, lang: .vi))
    #expect(StoryDetail.hasText(english, lang: .en))
    // A Vietnamese summary with no Vietnamese title still makes a Vietnamese column.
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
    #expect(StoryDetail.pictures(story).map(\.absoluteString) == ["https://img.example/hero.png", "https://img.example/second.jpg"])
  }

  @Test func aStoryWithNoManifestHasOnlyItsHero() throws {
    let story = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T","image_url":"https://img.example/hero.png"}"#)
    #expect(StoryDetail.pictures(story).map(\.absoluteString) == ["https://img.example/hero.png"])
    let bare = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T"}"#)
    #expect(StoryDetail.pictures(bare).isEmpty)
  }

  @Test func aBrokenManifestKeepsTheStory() throws {
    let story = try item(#"{"id":"abcdef123","url":"https://a.b","title":"T","media_manifest":"oops"}"#)
    #expect(story.title == "T")
    #expect(story.media.isEmpty)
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
}
