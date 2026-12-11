import AIDRKit
import Foundation
import Testing

/// The rules that decide, field by field, what a signed-in reader ends up
/// with when this iPhone's copy meets the account's. A reader must never lose
/// a choice without the app being able to say which one.
struct PrefsMergeTests {
  private func doc(_ fields: [String: (JSONValue, Int64)]) -> PrefsDocument {
    PrefsDocument(fields: fields.mapValues { PrefsField(v: $0.0, t: $0.1) })
  }

  @Test func anEmptyAccountTakesThisIPhonesCopy() {
    let local = doc(["accent": (.string("rose"), 5), "layout": (.string("comfortable"), 0)])
    let result = PrefsMerge.merge(local: local, cloud: nil)
    #expect(result.merged == local)
    #expect(result.needsUpload)
    #expect(PrefsMerge.merge(local: local, cloud: PrefsDocument()).needsUpload, "a row with no fields is empty too")
  }

  @Test func untouchedDefaultsAdoptTheAccountWithoutAReport() {
    let local = doc(["accent": (.string("yellow"), 0), "layout": (.string("comfortable"), 0)])
    let cloud = doc(["accent": (.string("violet"), 9_000), "layout": (.string("newspaper"), 8_000)])
    let result = PrefsMerge.merge(local: local, cloud: cloud)
    #expect(result.merged == cloud)
    #expect(!result.needsUpload, "adopting the account writes nothing back")
    #expect(result.tookFromAccount.isEmpty, "a default the reader never chose is not a loss")
  }

  @Test func theLaterChoiceWinsEachFieldAndTheLoserIsNamed() {
    let local = doc(["accent": (.string("rose"), 20_000), "layout": (.string("compact"), 3_000)])
    let cloud = doc(["accent": (.string("violet"), 10_000), "layout": (.string("newspaper"), 8_000)])
    let result = PrefsMerge.merge(local: local, cloud: cloud)
    #expect(result.merged.fields["accent"] == PrefsField(v: .string("rose"), t: 20_000))
    #expect(result.merged.fields["layout"] == PrefsField(v: .string("newspaper"), t: 8_000))
    #expect(result.keptFromDevice == ["accent"])
    #expect(result.tookFromAccount == ["layout"])
    #expect(result.needsUpload, "the account must learn this iPhone's newer accent")
  }

  @Test func aTieGoesToTheAccountSoASecondDeviceAdoptsTheFirst() {
    // Both installs predate sync, so both choices carry the seed stamp 1.
    let local = doc(["accent": (.string("rose"), 1)])
    let cloud = doc(["accent": (.string("violet"), 1)])
    let result = PrefsMerge.merge(local: local, cloud: cloud)
    #expect(result.merged == cloud)
    #expect(result.tookFromAccount == ["accent"], "this iPhone's own choice lost, so it is reported")
  }

  @Test func aFieldOnOneSideOnlyIsKept() {
    let local = doc(["accent": (.string("rose"), 5)])
    let cloud = doc(["timelines": (.object(["papers": .object(["keywords": .array([.string("agents")])])]), 7)])
    let result = PrefsMerge.merge(local: local, cloud: cloud)
    #expect(result.merged.fields.keys.sorted() == ["accent", "timelines"])
    #expect(result.merged.fields["timelines"] == cloud.fields["timelines"], "a field from a newer build survives")
    #expect(result.needsUpload)
  }

  @Test func theSameSetInAnotherOrderIsNotAChange() {
    let local = doc(["interests": (.array([.string("papers"), .string("chips")]), 50)])
    let cloud = doc(["interests": (.array([.string("chips"), .string("papers")]), 10)])
    let result = PrefsMerge.merge(local: local, cloud: cloud)
    #expect(!result.needsUpload, "a Swift Set encodes in a different order in each process")
    #expect(result.keptFromDevice.isEmpty)
  }
}

/// The choices that sync and the ones that describe only this iPhone.
struct SyncedPrefsTests {
  @Test func everyReaderPrefAndTheNotificationChoicesSync() {
    var prefs = ReaderPrefs()
    prefs.accent = .rose
    prefs.interests = [.papers]
    var notify = NotifyChoices()
    notify.minutes = 600
    notify.trending = false
    let values = SyncedPrefs.values(prefs: prefs, notify: notify)
    #expect(values["accent"] == .string("rose"))
    #expect(values["interests"] == .array([.string("papers")]))
    #expect(values["timeline"] != nil)
    #expect(values[SyncedPrefs.notifyMinutes] == .int(600))
    #expect(values[SyncedPrefs.notifyTrending] == .bool(false))
  }

  @Test func theNotificationMainSwitchAndOtherDeviceKeysNeverSync() {
    let names = SyncedPrefs.values(prefs: ReaderPrefs(), notify: NotifyChoices()).keys
    // The main switch stands for this iPhone's permission; the rest describe this install.
    for local in ["enabled", "token", "refresh", "paperCard", "analytics", "onboarding", "install"] {
      #expect(!names.contains { $0.localizedCaseInsensitiveContains(local) }, "\(local) must stay on the device")
    }
  }

  @Test func valuesRoundTripAndAnUnreadableValueKeepsOnlyItsDefault() {
    var prefs = ReaderPrefs()
    prefs.layout = .newspaper
    var values = SyncedPrefs.values(prefs: prefs, notify: NotifyChoices())
    values["appearance"] = .string("sepia")
    values["accent"] = .string("violet")
    values[SyncedPrefs.notifyMinutes] = .int(99_999)
    let (applied, notify) = SyncedPrefs.apply(values, prefs: ReaderPrefs(), notify: NotifyChoices())
    #expect(applied.layout == .newspaper)
    #expect(applied.accent == .violet)
    #expect(applied.appearance == .system, "an appearance from a newer build falls back alone")
    #expect(notify.minutes == 24 * 60 - 1, "a time out of range is clamped")
  }

  @Test func notificationChoicesReadAndWriteTheSettingsKeys() throws {
    let defaults = try #require(UserDefaults(suiteName: "SyncedPrefsTests-\(UUID().uuidString)"))
    #expect(NotifyChoices.read(defaults) == NotifyChoices(), "absent keys mean the defaults")
    var choices = NotifyChoices()
    choices.minutes = 540
    choices.weekly = false
    choices.write(defaults)
    #expect(defaults.integer(forKey: SettingsKey.notifyMinutes) == 540)
    #expect(defaults.object(forKey: SettingsKey.notifyWeekly) as? Bool == false)
    #expect(defaults.object(forKey: SettingsKey.notifyDaily) == nil, "an unchanged kind is not written")
    #expect(NotifyChoices.read(defaults) == choices)
  }
}
