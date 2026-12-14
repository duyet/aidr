import Foundation


public struct PrefsField: Codable, Hashable, Sendable {
  public var v: JSONValue
  public var t: Int64

  public init(v: JSONValue, t: Int64) {
    self.v = v
    self.t = t
  }
}

public struct PrefsDocument: Codable, Hashable, Sendable {
  public static let currentSchema = 1

  public var schemaVersion: Int
  public var fields: [String: PrefsField]

  public init(fields: [String: PrefsField] = [:]) {
    schemaVersion = Self.currentSchema
    self.fields = fields
  }

  public func sameFields(as other: PrefsDocument) -> Bool {
    fields.count == other.fields.count
      && fields.allSatisfy { name, field in
        guard let theirs = other.fields[name] else { return false }
        return theirs.t == field.t && theirs.v.sameValue(as: field.v)
      }
  }
}

public struct NotifyChoices: Hashable, Sendable {
  public var minutes = NotifyPrefs.defaultMinutes
  public var daily = true
  public var editionReady = true
  public var trending = true
  public var weekly = true

  public init() {}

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

  public func write(_ defaults: UserDefaults) {
    let saved = Self.read(defaults)
    if saved.minutes != minutes { defaults.set(minutes, forKey: SettingsKey.notifyMinutes) }
    if saved.daily != daily { defaults.set(daily, forKey: SettingsKey.notifyDaily) }
    if saved.editionReady != editionReady { defaults.set(editionReady, forKey: SettingsKey.notifyEditionReady) }
    if saved.trending != trending { defaults.set(trending, forKey: SettingsKey.notifyTrending) }
    if saved.weekly != weekly { defaults.set(weekly, forKey: SettingsKey.notifyWeekly) }
  }
}

public enum SyncedPrefs {
  public static let notifyMinutes = "notify.minutes"
  public static let notifyDaily = "notify.daily"
  public static let notifyEditionReady = "notify.editionReady"
  public static let notifyTrending = "notify.trending"
  public static let notifyWeekly = "notify.weekly"

  public static func values(prefs: ReaderPrefs, notify: NotifyChoices) -> [String: JSONValue] {
    var values = object(prefs)
    values[notifyMinutes] = .int(notify.minutes)
    values[notifyDaily] = .bool(notify.daily)
    values[notifyEditionReady] = .bool(notify.editionReady)
    values[notifyTrending] = .bool(notify.trending)
    values[notifyWeekly] = .bool(notify.weekly)
    return values
  }

  public static var defaults: [String: JSONValue] { values(prefs: ReaderPrefs(), notify: NotifyChoices()) }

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

public struct PrefsMergeResult: Equatable, Sendable {
  public var merged: PrefsDocument
  public var tookFromAccount: [String]
  public var keptFromDevice: [String]
  public var needsUpload: Bool
}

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
