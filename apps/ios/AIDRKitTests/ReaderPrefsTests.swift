import AIDRKit
import Foundation
import Testing

@MainActor
struct ReaderPrefsTests {
  private func freshDefaults() -> UserDefaults {
    let name = "ReaderPrefsTests-\(UUID().uuidString)"
    return UserDefaults(suiteName: name)!
  }

  @Test func summariesStartOnEvenWhereAnOlderBuildSavedOff() throws {
    let old = try JSONDecoder().decode(ReaderPrefs.self, from: Data(#"{"summaries":false,"accent":"rose"}"#.utf8))
    #expect(old.summaries, "the older build wrote its default, not a choice")
    #expect(old.accent == .rose)

    var prefs = ReaderPrefs()
    prefs.summaries = false
    let again = try JSONDecoder().decode(ReaderPrefs.self, from: JSONEncoder().encode(prefs))
    #expect(!again.summaries, "turning them off now is kept")
  }

  @Test func savedChoicesSurviveARelaunch() {
    let defaults = freshDefaults()
    let store = ReaderPrefsStore(defaults: defaults)
    store.prefs.appearance = .cream
    store.prefs.bodyFont = .serif
    store.prefs.accent = .violet
    store.prefs.digestCount = 16

    let relaunched = ReaderPrefsStore(defaults: defaults)
    #expect(relaunched.prefs.appearance == .cream)
    #expect(relaunched.prefs.bodyFont == .serif)
    #expect(relaunched.prefs.accent == .violet)
    #expect(relaunched.prefs.digestCount == 16)
  }

  @Test func olderOrBrokenSavedValuesKeepDefaults() throws {
    let json = #"{"appearance":"dark","accent":"teal","digestCount":9}"#
    let prefs = try JSONDecoder().decode(ReaderPrefs.self, from: Data(json.utf8))
    #expect(prefs.appearance == .dark)
    #expect(prefs.accent == .yellow)
    #expect(prefs.digestCount == 8)
    #expect(prefs.highlight == .topic)
  }

  @Test func headlinesDefaultToTheSystemFontAndASavedSerifStaysSerif() throws {
    let fresh = try JSONDecoder().decode(ReaderPrefs.self, from: Data(#"{"appearance":"dark"}"#.utf8))
    #expect(fresh.headFont == .sans)
    let saved = try JSONDecoder().decode(ReaderPrefs.self, from: Data(#"{"headFont":"serif","accent":"rose"}"#.utf8))
    #expect(saved.headFont == .serif, "a reader who chose serif keeps it")
  }

  @Test func theOldIOSThemeSwitchesTitlesToTheSystemFont() throws {
    let defaults = freshDefaults()
    var old = ReaderPrefs()
    old.headFont = .serif
    defaults.set(try JSONEncoder().encode(old), forKey: ReaderPrefsStore.defaultsKey)
    let store = ReaderPrefsStore(defaults: defaults)
    #expect(store.prefs.headFont == .sans)
    #expect(store.prefs.preset == .ios)

    let kept = freshDefaults()
    var custom = ReaderPrefs()
    custom.headFont = .serif
    custom.accent = .rose
    kept.set(try JSONEncoder().encode(custom), forKey: ReaderPrefsStore.defaultsKey)
    #expect(ReaderPrefsStore(defaults: kept).prefs.headFont == .serif)
  }

  @Test func aRetiredImageDigestViewDecodesToTheDefault() throws {
    let json = #"{"digestView":"image","appearance":"dark"}"#
    let prefs = try JSONDecoder().decode(ReaderPrefs.self, from: Data(json.utf8))
    #expect(prefs.digestView == .rows3, "the thumbnails-only choice is gone; thumbnails always show")
    #expect(prefs.appearance == .dark, "the rest of the saved prefs survive")
    let three = try JSONDecoder().decode(ReaderPrefs.self, from: Data(#"{"digestView":"rows3"}"#.utf8))
    #expect(three.digestView == .rows3)
  }

  @Test func interestsSurviveARelaunchAndAnUnknownOneDropsAlone() throws {
    let defaults = freshDefaults()
    let store = ReaderPrefsStore(defaults: defaults)
    store.prefs.interests = [.papers, .chips]
    #expect(ReaderPrefsStore(defaults: defaults).prefs.interests == [.papers, .chips])

    let json = #"{"interests":["papers","robots","policy"],"accent":"rose"}"#
    let prefs = try JSONDecoder().decode(ReaderPrefs.self, from: Data(json.utf8))
    #expect(prefs.interests == [.papers, .policy], "an interest from a newer build costs only itself")
    #expect(prefs.accent == .rose)
    #expect(ReaderPrefs().interests.isEmpty)
  }

  @Test func onlyMyTopicsIsOffByDefaultAndSurvivesARelaunch() throws {
    let old = try JSONDecoder().decode(ReaderPrefs.self, from: Data(#"{"interests":["papers"]}"#.utf8))
    #expect(!old.onlyMyTopics, "a reader of an earlier build keeps every story")
    #expect(old.interests == [.papers])
    #expect(old.topicFilter.isEmpty, "topics alone filter nothing")

    let defaults = freshDefaults()
    let store = ReaderPrefsStore(defaults: defaults)
    #expect(!store.prefs.onlyMyTopics)
    store.prefs.onlyMyTopics = true
    #expect(store.prefs.topicFilter.isEmpty, "the switch with no topic narrows nothing")
    store.prefs.interests = [.chips]
    #expect(store.prefs.topicFilter == [.chips])
    let again = ReaderPrefsStore(defaults: defaults).prefs
    #expect(again.onlyMyTopics && again.interests == [.chips])
  }

  @Test func theTimelineSurvivesARelaunchAndStartsOnNews() throws {
    let defaults = freshDefaults()
    let store = ReaderPrefsStore(defaults: defaults)
    #expect(store.prefs.timeline == .news, "a new reader starts on the news")
    store.prefs.timeline = .papers
    #expect(ReaderPrefsStore(defaults: defaults).prefs.timeline == .papers)

    let json = #"{"timeline":"podcasts","accent":"rose"}"#
    let prefs = try JSONDecoder().decode(ReaderPrefs.self, from: Data(json.utf8))
    #expect(prefs.timeline == .news, "a timeline from a newer build falls back to the news")
    #expect(prefs.accent == .rose)
  }

  @Test func languageOverrideBeatsTheSystem() {
    #expect(ReaderLanguage.system.resolve(["vi-VN"]) == .vi)
    #expect(ReaderLanguage.en.resolve(["vi-VN"]) == .en)
    #expect(ReaderLanguage.vi.resolve(["en-US"]) == .vi)
  }
}
