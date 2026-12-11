import Foundation

// Reader preferences that follow a signed-in account (GET/PUT
// aidr.today/api/me/prefs). Signed out, nothing here is sent: the app keeps
// every choice in UserDefaults as before. Each preference is one field with
// the time it was last chosen, and two copies merge field by field, the later
// choice winning (`PrefsMerge`).
//
// What syncs: every ReaderPrefs value and the notification choices below.
// What never syncs, because it describes this iPhone and not the reader: the
// notification main switch (it stands for the system permission), a push
// token, the last refresh, the closed paper card, the analytics id and switch,
// and the onboarding state.

/// One synced preference: its value and when it was last chosen, in
/// milliseconds since 1970. 0 means never chosen: the default.
public struct PrefsField: Codable, Hashable, Sendable {
  public var v: JSONValue
  public var t: Int64

  public init(v: JSONValue, t: Int64) {
    self.v = v
    self.t = t
  }
}

/// What the server stores for an account. Fields this build does not know
/// are kept and sent back unchanged.
public struct PrefsDocument: Codable, Hashable, Sendable {
  public static let currentSchema = 1

  public var schemaVersion: Int
  public var fields: [String: PrefsField]

  public init(fields: [String: PrefsField] = [:]) {
    schemaVersion = Self.currentSchema
    self.fields = fields
  }

  /// Same names, stamps and values (`JSONValue.sameValue`).
  public func sameFields(as other: PrefsDocument) -> Bool {
    fields.count == other.fields.count
      && fields.allSatisfy { name, field in
        guard let theirs = other.fields[name] else { return false }
        return theirs.t == field.t && theirs.v.sameValue(as: field.v)
      }
  }
}

/// The notification choices that follow the account: the daily time and the
/// kinds. Not the main switch, `SettingsKey.notifyEnabled`: it flips only
/// once this iPhone has the permission.
public struct NotifyChoices: Hashable, Sendable {
  public var minutes = NotifyPrefs.defaultMinutes
  public var daily = true
  public var editionReady = true
  public var trending = true
  public var weekly = true

  public init() {}

  /// The raw switches, as the Settings rows store them (absent means on).
  public static func read(_ defaults: UserDefaults) -> NotifyChoices {
    func kind(_ key: String) -> Bool { defaults.object(forKey: key) == nil ? true : defaults.bool(forKey: key) }
    var choices = NotifyChoices()
    choices.minutes = NotifyPrefs.minutes(defaults)
    choices.daily = kind(SettingsKey.notifyDaily)
    choices.editionReady = kind(SettingsKey.notifyEditionReady)
    choices.trending = kind(SettingsKey.notifyTrending)
    choices.weekly = kind(SettingsKey.notifyWeekly)
    return choices
  }

  /// Writes only what differs, so an unchanged key posts no change.
  public func write(_ defaults: UserDefaults) {
    let saved = Self.read(defaults)
    if saved.minutes != minutes { defaults.set(minutes, forKey: SettingsKey.notifyMinutes) }
    if saved.daily != daily { defaults.set(daily, forKey: SettingsKey.notifyDaily) }
    if saved.editionReady != editionReady { defaults.set(editionReady, forKey: SettingsKey.notifyEditionReady) }
    if saved.trending != trending { defaults.set(trending, forKey: SettingsKey.notifyTrending) }
    if saved.weekly != weekly { defaults.set(weekly, forKey: SettingsKey.notifyWeekly) }
  }
}

/// Turns the local choices into named field values and back.
public enum SyncedPrefs {
  /// Notification field names. The prefix keeps them apart from ReaderPrefs keys.
  public static let notifyMinutes = "notify.minutes"
  public static let notifyDaily = "notify.daily"
  public static let notifyEditionReady = "notify.editionReady"
  public static let notifyTrending = "notify.trending"
  public static let notifyWeekly = "notify.weekly"

  /// One value per ReaderPrefs key (its JSON form, so a field added to
  /// ReaderPrefs, such as a per-timeline config, syncs with no change here),
  /// plus the notification choices.
  public static func values(prefs: ReaderPrefs, notify: NotifyChoices) -> [String: JSONValue] {
    var values = object(prefs)
    values[notifyMinutes] = .int(notify.minutes)
    values[notifyDaily] = .bool(notify.daily)
    values[notifyEditionReady] = .bool(notify.editionReady)
    values[notifyTrending] = .bool(notify.trending)
    values[notifyWeekly] = .bool(notify.weekly)
    return values
  }

  /// The values a fresh install has.
  public static var defaults: [String: JSONValue] { values(prefs: ReaderPrefs(), notify: NotifyChoices()) }

  /// `values` laid over the current choices. A value this build cannot read
  /// (an appearance from a newer build) leaves that one choice at its default,
  /// as ReaderPrefs decoding always does.
  public static func apply(
    _ values: [String: JSONValue], prefs: ReaderPrefs, notify: NotifyChoices
  ) -> (ReaderPrefs, NotifyChoices) {
    var merged = object(prefs)
    for (name, value) in values where !name.hasPrefix("notify.") {
      merged[name] = value
    }
    let newPrefs = (try? JSONEncoder().encode(JSONValue.object(merged)))
      .flatMap { try? JSONDecoder().decode(ReaderPrefs.self, from: $0) } ?? prefs

    var newNotify = notify
    switch values[notifyMinutes] {
    case .int(let minutes)?: newNotify.minutes = NotifyPrefs.clamp(minutes)
    case .double(let minutes)? where minutes.isFinite: newNotify.minutes = NotifyPrefs.clamp(Int(min(max(minutes, 0), 24 * 60)))
    default: break
    }
    if case .bool(let on)? = values[notifyDaily] { newNotify.daily = on }
    if case .bool(let on)? = values[notifyEditionReady] { newNotify.editionReady = on }
    if case .bool(let on)? = values[notifyTrending] { newNotify.trending = on }
    if case .bool(let on)? = values[notifyWeekly] { newNotify.weekly = on }
    return (newPrefs, newNotify)
  }

  private static func object(_ prefs: ReaderPrefs) -> [String: JSONValue] {
    guard let data = try? JSONEncoder().encode(prefs),
      case .object(let fields)? = try? JSONDecoder().decode(JSONValue.self, from: data)
    else { return [:] }
    return fields
  }
}

/// What a merge decided.
public struct PrefsMergeResult: Equatable, Sendable {
  public var merged: PrefsDocument
  /// Fields where the account's value replaced one chosen on this iPhone.
  public var tookFromAccount: [String]
  /// Fields where this iPhone's value replaced one chosen in the account.
  public var keptFromDevice: [String]
  /// The merged copy differs from the account's, so it is written back.
  public var needsUpload: Bool
}

/// Merges this iPhone's copy with the account's, field by field.
///
/// - No account copy: this iPhone's is uploaded as it is.
/// - A field on one side only is kept.
/// - Equal values keep the account's field, so nothing is written for them.
/// - Different values: the later choice wins. A tie goes to the account, so
///   a second device adopts what the first one uploaded. A field never chosen
///   on this iPhone (stamp 0, the default) always takes the account's value,
///   which is how a fresh iPhone adopts the account.
/// - A field where one side's real choice lost is named in the result, so the
///   app can say so and offer the other value back. Nothing is dropped silently.
public enum PrefsMerge {
  public static func merge(local: PrefsDocument, cloud: PrefsDocument?) -> PrefsMergeResult {
    guard let cloud, !cloud.fields.isEmpty else {
      return PrefsMergeResult(merged: local, tookFromAccount: [], keptFromDevice: [], needsUpload: true)
    }
    var fields = cloud.fields
    var took: [String] = []
    var kept: [String] = []
    for (name, mine) in local.fields {
      guard let theirs = cloud.fields[name] else {
        fields[name] = mine
        continue
      }
      if mine.v.sameValue(as: theirs.v) { continue }
      if mine.t > theirs.t {
        fields[name] = mine
        if theirs.t > 0 { kept.append(name) }
      } else if mine.t > 0 {
        took.append(name)
      }
    }
    let merged = PrefsDocument(fields: fields)
    return PrefsMergeResult(
      merged: merged, tookFromAccount: took.sorted(), keptFromDevice: kept.sorted(),
      needsUpload: !merged.sameFields(as: cloud))
  }
}
