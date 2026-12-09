import Foundation

/// How a story moved since the reader last looked at a list.
public enum RankMark: Equatable, Sendable {
  /// Not on the list last time.
  case fresh
  /// Climbed this many places.
  case up(Int)
}

/// Remembers the last order the reader saw of one list on one day, and marks
/// the stories that are new or climbed since. The first look at a day is
/// quiet. The marks stay until the order changes again.
public enum RankBoard {
  /// A climb of 3 places or more, or into the top 5, earns a mark. "New" is for
  /// a few stories added since the last look: when more than a third of the list
  /// would carry it, the last look was a different edition (or a short list), and
  /// no row says New.
  public static func diff(from previous: [String], to ids: [String]) -> [String: RankMark] {
    guard !previous.isEmpty else { return [:] }
    let before = Dictionary(previous.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
    var out: [String: RankMark] = [:]
    for (index, id) in ids.enumerated() {
      guard let was = before[id] else {
        out[id] = .fresh
        continue
      }
      let rose = was - index
      if rose >= 3 || (was >= 5 && index < 5) { out[id] = .up(rose) }
    }
    let fresh = out.filter { $0.value == .fresh }
    if fresh.count * 3 > ids.count { for id in fresh.keys { out[id] = nil } }
    return out
  }

  private struct Snap: Codable {
    var date: String
    var ids: [String]
    /// 0 is new; n is up n places.
    var marks: [String: Int]
  }

  /// The marks for `ids` on `date`, saved under one key per list, so the
  /// same order shows the same marks and a new day starts quiet.
  public static func marks(
    list: String, date: String, ids: [String], store: UserDefaults = .standard
  ) -> [String: RankMark] {
    guard !date.isEmpty else { return [:] }
    let key = "aidr.marks.\(list)"
    let saved = store.data(forKey: key).flatMap { try? JSONDecoder().decode(Snap.self, from: $0) }
    let sameDay = saved?.date == date ? saved : nil
    if let sameDay, sameDay.ids == ids {
      return sameDay.marks.mapValues { $0 == 0 ? RankMark.fresh : .up($0) }
    }
    let out = diff(from: sameDay?.ids ?? [], to: ids)
    let snap = Snap(
      date: date, ids: ids,
      marks: out.mapValues { mark in
        switch mark {
        case .fresh: 0
        case .up(let places): places
        }
      })
    if let data = try? JSONEncoder().encode(snap) { store.set(data, forKey: key) }
    return out
  }
}
