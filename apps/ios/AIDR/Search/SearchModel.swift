import Foundation
import Observation

@MainActor
@Observable
final class SearchModel {
  var query = ""
  private(set) var token = 0

  func open(_ query: String) {
    self.query = query
    token += 1
  }
}
