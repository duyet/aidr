import AIDRKit
import Foundation
import Testing
#if canImport(UIKit)
  import UIKit
#endif

/// The Swift tables are a copy of the web's apps/web/src/lib/interests.json.
struct InterestTableTests {
  private struct Table: Decodable {
    struct Interest: Decodable {
      let id: String
      let categories: [String]
      let tags: [String]
      let titlePattern: String?
    }
    struct Role: Decodable {
      let id: String
      let interests: [String]
    }
    let interests: [Interest]
    let roles: [Role]
  }

  private func table() throws -> Table {
    let apps = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let data = try Data(contentsOf: apps.appendingPathComponent("web/src/lib/interests.json"))
    return try JSONDecoder().decode(Table.self, from: data)
  }

  @Test func theInterestsMatchTheWebTable() throws {
    let shared = try table().interests
    #expect(shared.map(\.id) == ReaderInterest.allCases.map(\.rawValue))
    for entry in shared {
      let interest = try #require(ReaderInterest(rawValue: entry.id))
      #expect(interest.categories == Set(entry.categories), "\(entry.id) categories")
      #expect(interest.tags == Set(entry.tags), "\(entry.id) tags")
      #expect(interest.titlePattern == entry.titlePattern, "\(entry.id) pattern")
    }
  }

  /// Owner's TestFlight note, build 502: every topic has an icon, and no two
  /// share one, or a chip could not be told from its neighbour by it.
  @Test func everyTopicHasItsOwnSymbolThatExists() {
    let symbols = ReaderInterest.allCases.map(\.symbol)
    #expect(Set(symbols).count == symbols.count, "two topics share a symbol: \(symbols)")
    #if canImport(UIKit)
      for interest in ReaderInterest.allCases {
        #expect(UIImage(systemName: interest.symbol) != nil, "\(interest.rawValue): \(interest.symbol) is not an SF Symbol")
      }
    #endif
  }

  @Test func theRolesMatchTheWebTable() throws {
    let shared = try table().roles
    #expect(shared.map(\.id) == ReaderRole.allCases.map(\.rawValue))
    for entry in shared {
      let role = try #require(ReaderRole(rawValue: entry.id))
      #expect(role.interests.map(\.rawValue) == entry.interests, "\(entry.id)")
    }
  }
}
