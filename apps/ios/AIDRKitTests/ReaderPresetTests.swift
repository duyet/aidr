import AIDRKit
import Foundation
import Testing

struct ReaderPresetTests {
  @Test func everyPresetIsRecognisedAfterApplying() {
    for preset in ReaderPreset.allCases {
      #expect(preset.apply(to: ReaderPrefs()).preset == preset, "\(preset)")
    }
  }

  @Test func theDefaultLookIsTheIOSPreset() {
    #expect(ReaderPrefs().preset == .ios)
    #expect(ReaderPreset.ios.apply(to: ReaderPrefs()) == ReaderPrefs())
  }

  @Test func theIOSPresetUsesTheSystemFont() {
    #expect(ReaderPrefs().headFont == .sans)
    #expect(ReaderPrefs().bodyFont == .sans)
    #expect(ReaderPreset.ios.apply(to: ReaderPrefs()).headFont == .sans)
    var saved = ReaderPrefs()
    saved.headFont = .serif
    #expect(saved.preset == nil, "a chosen serif title leaves the iOS look")
  }

  @Test func presetsNeverMatchTwoAtOnce() {
    for preset in ReaderPreset.allCases {
      let prefs = preset.apply(to: ReaderPrefs())
      #expect(ReaderPreset.allCases.filter { $0.matches(prefs) } == [preset])
    }
  }

  @Test func changingOneFieldAfterAPresetShowsCustom() {
    var prefs = ReaderPreset.newspaper.apply(to: ReaderPrefs())
    prefs.accent = .blue
    #expect(prefs.preset == nil)
    prefs = ReaderPreset.eink.apply(to: ReaderPrefs())
    prefs.bodyFont = .serif
    #expect(prefs.preset == nil)
  }

  @Test func fieldsOutsideTheLookDoNotMakeItCustom() {
    var prefs = ReaderPrefs()
    prefs.language = .vi
    prefs.digestCount = 16
    prefs.bilingual = true
    prefs.thumbnails = false
    prefs = ReaderPreset.night.apply(to: prefs)
    #expect(prefs.preset == .night)
    #expect(prefs.language == .vi)
    #expect(prefs.digestCount == 16)
    #expect(prefs.bilingual)
    #expect(!prefs.thumbnails)
  }

  @Test func einkHasNoColorAndNoMotion() {
    var prefs = ReaderPreset.eink.apply(to: ReaderPrefs())
    #expect(prefs.imageFilter == .grayscale)
    #expect(!prefs.animates)
    #expect(!prefs.tintedSurfaces)
    #expect(!prefs.cardSurfaces)
    prefs.highlight = .topic
    #expect(prefs.effectiveHighlight == .none, "E-ink never colors a keyword")
  }

  @Test func nightDimsPicturesAndNewspaperKeepsRuledRows() {
    let night = ReaderPreset.night.apply(to: ReaderPrefs())
    #expect(night.imageFilter == .dim)
    #expect(night.animates)
    #expect(night.cardSurfaces)
    let paper = ReaderPreset.newspaper.apply(to: ReaderPrefs())
    #expect(paper.headFont == .serif && paper.bodyFont == .serif)
    #expect(paper.effectiveHighlight == .one)
    #expect(!paper.cardSurfaces)
    #expect(paper.imageFilter == .none)
  }

  @Test func presetTextIsWrittenInBothLanguages() {
    for preset in ReaderPreset.allCases {
      #expect(!preset.title(.vi).isEmpty && !preset.title(.en).isEmpty)
      #expect(preset.blurb(.vi) != preset.blurb(.en))
    }
  }

  @Test func newAppearancesSurviveASave() throws {
    for appearance in [ReaderAppearance.eink, .night] {
      var prefs = ReaderPrefs()
      prefs.appearance = appearance
      let data = try JSONEncoder().encode(prefs)
      #expect(try JSONDecoder().decode(ReaderPrefs.self, from: data).appearance == appearance)
    }
  }
}
