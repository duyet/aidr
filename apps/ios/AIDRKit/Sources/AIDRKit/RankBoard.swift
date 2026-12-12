import Foundation

public enum RankMark: Equatable, Sendable {
  case fresh
  case up(Int)
}

public enum RankBoard {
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
    var marks: [String: Int]
  }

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
